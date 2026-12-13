import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  BatchGetCommand,
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type { Db, Row } from './db';

interface Expressions {
  ConditionExpression?: string | undefined;
  UpdateExpression?: string | undefined;
  ExpressionAttributeNames?: Record<string, string> | undefined;
  ExpressionAttributeValues?: Row | undefined;
}

const PAGE = 3;

/**
 * An in-memory stand-in for the table, for tests. It understands only the parts of DynamoDB the
 * API uses and throws on anything else. Query pages are tiny, so that tests find code that reads
 * only the first.
 */
export class FakeDb implements Db {
  readonly tableName = 'table';
  readonly rows = new Map<string, Row>();
  /** Set to make chosen commands fail, as if the function had stopped half way. */
  fail: (command: object) => boolean = () => false;

  readonly client = {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each command has its own answer
    send: async (command: object): Promise<any> => {
      await Promise.resolve();
      if (this.fail(command)) throw new Error('DynamoDB is down');
      return this.run(command);
    },
  };

  put(...rows: Row[]): void {
    for (const row of rows) this.rows.set(keyOf(row), structuredClone(row));
  }

  get(key: Row): Row | undefined {
    return this.rows.get(keyOf(key));
  }

  /** Every row's key, sorted. */
  keys(): string[] {
    return [...this.rows.keys()].sort();
  }

  private run(command: object): object {
    if (command instanceof GetCommand) return { Item: this.copy(command.input.Key ?? {}) };
    if (command instanceof QueryCommand) return this.query(command);
    if (command instanceof ScanCommand)
      return { Items: [...this.rows.values()].map((row) => structuredClone(row)) };
    if (command instanceof BatchGetCommand) return this.batchGet(command);
    if (command instanceof BatchWriteCommand) return this.batchWrite(command);
    if (command instanceof TransactWriteCommand) return this.transact(command);
    const write =
      command instanceof PutCommand
        ? { Put: command.input }
        : command instanceof UpdateCommand
          ? { Update: command.input }
          : command instanceof DeleteCommand
            ? { Delete: command.input }
            : undefined;
    if (!write) throw new Error(`FakeDb has no ${command.constructor.name}`);
    const apply = this.prepare(write);
    if (!apply)
      throw Object.assign(new Error('failed'), { name: 'ConditionalCheckFailedException' });
    apply();
    return {};
  }

  private copy(key: Row): Row | undefined {
    return structuredClone(this.get(key));
  }

  private query({ input }: QueryCommand): object {
    const sortKey = input.IndexName ? `${input.IndexName}sk` : 'sk';
    const matches = [...this.rows.values()]
      .filter((row) => evaluate(input.KeyConditionExpression ?? '', row, input))
      .sort((a, b) => (String(a[sortKey]) < String(b[sortKey]) ? -1 : 1));
    if (input.ScanIndexForward === false) matches.reverse();
    const after = input.ExclusiveStartKey ? keyOf(input.ExclusiveStartKey) : undefined;
    const start = after ? matches.findIndex((row) => keyOf(row) === after) + 1 : 0;
    const page = matches.slice(start, start + PAGE);
    const last = start + PAGE < matches.length ? page.at(-1) : undefined;
    return {
      Items: structuredClone(page),
      ...(last && { LastEvaluatedKey: { pk: last.pk, sk: last.sk } }),
    };
  }

  private batchGet({ input }: BatchGetCommand): object {
    const keys = input.RequestItems?.[this.tableName]?.Keys ?? [];
    if (keys.length === 0 || keys.length > 100) throw new Error('A batch get takes 1 to 100 keys');
    if (new Set(keys.map(keyOf)).size !== keys.length) throw new Error('Repeated key');
    const [now, later] = [keys.slice(0, PAGE), keys.slice(PAGE)];
    return {
      Responses: { [this.tableName]: now.flatMap((key) => this.copy(key) ?? []) },
      UnprocessedKeys: later.length > 0 ? { [this.tableName]: { Keys: later } } : {},
    };
  }

  private batchWrite({ input }: BatchWriteCommand): object {
    const requests = input.RequestItems?.[this.tableName] ?? [];
    if (requests.length === 0 || requests.length > 25)
      throw new Error('A batch write takes 1 to 25 requests');
    const [now, later] = [requests.slice(0, PAGE), requests.slice(PAGE)];
    for (const request of now) {
      if (!request.DeleteRequest?.Key) throw new Error('FakeDb only batches deletes');
      this.rows.delete(keyOf(request.DeleteRequest.Key));
    }
    return { UnprocessedItems: later.length > 0 ? { [this.tableName]: later } : {} };
  }

  private transact({ input }: TransactWriteCommand): object {
    const prepared = (input.TransactItems ?? []).map((item) => this.prepare(item));
    if (prepared.some((apply) => !apply))
      throw new TransactionCanceledException({
        message: 'cancelled',
        $metadata: {},
        CancellationReasons: prepared.map((apply) => ({
          Code: apply ? 'None' : 'ConditionalCheckFailed',
        })),
      });
    for (const apply of prepared) apply?.();
    return {};
  }

  /** Checks a write's condition now, and gives back how to make it; undefined if it fails. */
  private prepare(item: {
    Put?: Expressions & { Item?: Row | undefined };
    Update?: Expressions & { Key?: Row | undefined };
    Delete?: Expressions & { Key?: Row | undefined };
    ConditionCheck?: Expressions & { Key?: Row | undefined };
  }): (() => void) | undefined {
    const write = item.Put ?? item.Update ?? item.Delete ?? item.ConditionCheck;
    const key = item.Put?.Item ?? (write as { Key?: Row } | undefined)?.Key;
    if (!write || !key) throw new Error('FakeDb does not know this write');
    const id = keyOf(key);
    const row = this.rows.get(id) ?? {};
    if (write.ConditionExpression && !evaluate(write.ConditionExpression, row, write))
      return undefined;
    return () => {
      if (item.Put) this.rows.set(id, structuredClone(key));
      if (item.Delete) this.rows.delete(id);
      if (item.Update) this.rows.set(id, update({ ...key, ...row }, item.Update));
    };
  }
}

const keyOf = (row: Row): string => `${String(row.pk)} ${String(row.sk)}`;

/** Reads an expression from left to right. */
class Reader {
  private readonly tokens: string[];
  constructor(
    text: string,
    private readonly row: Row,
    private readonly from: Expressions,
  ) {
    this.tokens = text.match(/[#:]?\w+|<>|<=|>=|[=<>(),+-]/g) ?? [];
    if (this.tokens.join('') !== text.replace(/\s/g, '')) throw new Error(`FakeDb: ${text}`);
  }

  peek = () => this.tokens[0];
  next = (): string => {
    const token = this.tokens.shift();
    if (token === undefined) throw new Error('FakeDb: the expression ended early');
    return token;
  };
  skip(expected: string): void {
    const token = this.next();
    if (token !== expected) throw new Error(`FakeDb expected ${expected}, not ${token}`);
  }
  take(token: string): boolean {
    if (this.peek() !== token) return false;
    this.next();
    return true;
  }

  name(): string {
    const token = this.next();
    if (!token.startsWith('#')) return token;
    const name = this.from.ExpressionAttributeNames?.[token];
    if (name === undefined) throw new Error(`FakeDb: no name for ${token}`);
    return name;
  }

  value(): unknown {
    if (!this.peek()?.startsWith(':')) return this.row[this.name()];
    const token = this.next();
    const values = this.from.ExpressionAttributeValues ?? {};
    if (!(token in values)) throw new Error(`FakeDb: no value for ${token}`);
    return values[token];
  }

  anyOf(): boolean {
    let result = this.allOf();
    while (this.take('OR')) result = this.allOf() || result;
    return result;
  }

  private allOf(): boolean {
    let result = this.test();
    while (this.take('AND')) result = this.test() && result;
    return result;
  }

  private test(): boolean {
    if (this.take('(')) {
      const result = this.anyOf();
      this.skip(')');
      return result;
    }
    if (this.take('attribute_exists')) return this.exists();
    if (this.take('attribute_not_exists')) return !this.exists();
    if (this.take('begins_with')) {
      this.skip('(');
      const value = this.value();
      this.skip(',');
      const start = this.value();
      this.skip(')');
      return typeof value === 'string' && value.startsWith(String(start));
    }
    const left = this.value();
    const operator = this.next();
    const right = this.value() as string;
    const known = left !== undefined;
    switch (operator) {
      case '=':
        return left === right;
      case '<>':
        return left !== right;
      case '<':
        return known && (left as string) < right;
      case '<=':
        return known && (left as string) <= right;
      case '>':
        return known && (left as string) > right;
      case '>=':
        return known && (left as string) >= right;
      case 'BETWEEN': {
        this.skip('AND');
        // Read even when the first half is false, so that nothing is left over.
        const last = this.value() as string;
        return known && (left as string) >= right && (left as string) <= last;
      }
      default:
        throw new Error(`FakeDb has no ${operator}`);
    }
  }

  private exists(): boolean {
    this.skip('(');
    const found = this.row[this.name()] !== undefined;
    this.skip(')');
    return found;
  }
}

function evaluate(text: string, row: Row, from: Expressions): boolean {
  const reader = new Reader(text, row, from);
  const result = reader.anyOf();
  if (reader.peek() !== undefined) throw new Error(`FakeDb could not read all of: ${text}`);
  return result;
}

function update(row: Row, from: Expressions): Row {
  const after = structuredClone(row);
  const reader = new Reader(from.UpdateExpression ?? '', row, from);
  while (reader.peek() !== undefined) {
    const section = reader.next();
    do {
      const name = reader.name();
      if (section === 'SET') {
        reader.skip('=');
        let value = reader.value();
        if (reader.take('+')) value = Number(value) + Number(reader.value());
        else if (reader.take('-')) value = Number(value) - Number(reader.value());
        if (Number.isNaN(value)) throw new Error(`FakeDb: ${name} is not a number`);
        after[name] = structuredClone(value);
      } else if (section === 'ADD') after[name] = Number(row[name] ?? 0) + Number(reader.value());
      else if (section === 'REMOVE') Reflect.deleteProperty(after, name);
      else throw new Error(`FakeDb has no ${section}`);
    } while (reader.take(','));
  }
  return after;
}
