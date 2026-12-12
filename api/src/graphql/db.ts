import {
  BatchGetCommand,
  BatchWriteCommand,
  QueryCommand,
  ScanCommand,
  type DeleteCommand,
  type GetCommand,
  type PutCommand,
  type QueryCommandInput,
  type TransactWriteCommand,
  type UpdateCommand,
} from '@aws-sdk/lib-dynamodb';

export type Row = Record<string, unknown>;
export interface Key extends Row {
  pk: string;
  sk: string;
}

/** The app's one table, and the few things done to it. */
export interface Db {
  tableName: string;
  client: {
    send(command: GetCommand): Promise<{ Item?: Row | undefined }>;
    send(
      command: QueryCommand | ScanCommand,
    ): Promise<{ Items?: Row[] | undefined; LastEvaluatedKey?: Row | undefined }>;
    send(command: BatchGetCommand): Promise<{
      Responses?: Record<string, Row[]> | undefined;
      UnprocessedKeys?: BatchGetCommand['input']['RequestItems'];
    }>;
    send(
      command: BatchWriteCommand,
    ): Promise<{ UnprocessedItems?: BatchWriteCommand['input']['RequestItems'] }>;
    send(
      command: PutCommand | UpdateCommand | DeleteCommand | TransactWriteCommand,
    ): Promise<unknown>;
  };
}

const BATCH_GET_MAX = 100;
const BATCH_WRITE_MAX = 25;

/** Every row a query finds, however many pages it takes. */
export async function queryAll(
  db: Db,
  input: Omit<QueryCommandInput, 'TableName' | 'ExclusiveStartKey'>,
): Promise<Row[]> {
  const rows: Row[] = [];
  let next: Row | undefined;
  do {
    const page = await db.client.send(
      new QueryCommand({
        ...input,
        TableName: db.tableName,
        ...(next && { ExclusiveStartKey: next }),
      }),
    );
    rows.push(...(page.Items ?? []));
    next = page.LastEvaluatedKey;
  } while (next);
  return rows;
}

/** Every row in the table. Only the admin panel does this: it reads everything. */
export async function scanAll(db: Db): Promise<Row[]> {
  const rows: Row[] = [];
  let next: Row | undefined;
  do {
    const page = await db.client.send(
      new ScanCommand({ TableName: db.tableName, ...(next && { ExclusiveStartKey: next }) }),
    );
    rows.push(...(page.Items ?? []));
    next = page.LastEvaluatedKey;
  } while (next);
  return rows;
}

/** Those of these rows that exist, in any order. */
export async function getAll(db: Db, keys: Key[]): Promise<Row[]> {
  const rows: Row[] = [];
  let rest = [...keys];
  while (rest.length > 0) {
    const asked = rest.splice(0, BATCH_GET_MAX);
    const answer = await db.client.send(
      new BatchGetCommand({ RequestItems: { [db.tableName]: { Keys: asked } } }),
    );
    rows.push(...(answer.Responses?.[db.tableName] ?? []));
    const unread = (answer.UnprocessedKeys?.[db.tableName]?.Keys ?? []) as Key[];
    rest = [...unread, ...rest];
    await pauseIf(unread.length === asked.length);
  }
  return rows;
}

export async function deleteAll(db: Db, keys: Key[]): Promise<void> {
  let rest = [...keys];
  while (rest.length > 0) {
    const asked = rest.splice(0, BATCH_WRITE_MAX);
    const answer = await db.client.send(
      new BatchWriteCommand({
        RequestItems: { [db.tableName]: asked.map((Key) => ({ DeleteRequest: { Key } })) },
      }),
    );
    const undone = (answer.UnprocessedItems?.[db.tableName] ?? []).map(
      (request) => request.DeleteRequest?.Key as Key,
    );
    rest = [...undone, ...rest];
    await pauseIf(undone.length === asked.length);
  }
}

/** DynamoDB does nothing in a batch when it is too busy, so give it a moment. */
const pauseIf = (busy: boolean): Promise<void> =>
  busy ? new Promise((resolve) => setTimeout(resolve, 100)) : Promise.resolve();

export const keyOf = ({ pk, sk }: Row): Key => ({ pk: String(pk), sk: String(sk) });

/** Whether a write was refused because its condition did not hold. */
export const conditionFailed = (error: unknown): boolean =>
  error instanceof Error && error.name === 'ConditionalCheckFailedException';

/** Which writes in a refused transaction had a condition that did not hold; none if it failed some other way. */
export function failedConditions(error: unknown): boolean[] {
  if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') return [];
  return reasons(error).map((code) => code === 'ConditionalCheckFailed');
}

/** Whether a write was refused because something else was changing the same rows. */
export function rowsBusy(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'TransactionConflictException') return true;
  return (
    error.name === 'TransactionCanceledException' && reasons(error).includes('TransactionConflict')
  );
}

/** Makes a write, trying again for a while if something else is changing the same rows. */
export async function untilFree(write: () => Promise<unknown>): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      await write();
      return;
    } catch (error) {
      if (!rowsBusy(error) || tries === 6) throw error;
    }
    // Longer each time, and not the same for two people who got in each other's way.
    await new Promise((resolve) => setTimeout(resolve, 2 ** tries * 5 * (1 + Math.random())));
  }
}

const reasons = (error: Error): (string | undefined)[] =>
  ((error as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? []).map(
    ({ Code }) => Code,
  );
