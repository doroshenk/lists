import { GetCommand, PutCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import {
  applyEdit,
  sanitizeItem,
  validateItemName,
  validateItemNote,
  validateItemQuantity,
  type Action,
  type Field,
  type ItemState,
  type ItemValues,
  type NameResult,
  type Stamp,
} from '@lists/shared';
import { allow, isUuid } from './access';
import { conditionFailed, failedConditions, queryAll, rowsBusy, type Db, type Row } from './db';
import { UserError } from './errors';
import { itemKey, listKey } from './keys';
import { displayNames } from './profile';

export const MAX_ACTIVE = 500;
const CHECKED_KEPT_SECONDS = 48 * 60 * 60;
const DELETED_KEPT_SECONDS = 30 * 24 * 60 * 60;
const MAX_TRIES = 6;
/** Most items cleared by one request. */
const MAX_CLEARED = 500;
/** Items cleared at the same time. */
const CLEAR_TOGETHER = 25;

/** What the app is told about an item. Each field has when it changed and by whom, for merging. */
export interface Item {
  id: string;
  created: Stamp;
  name: Field<string> | null;
  quantity: Field<string> | null;
  note: Field<string> | null;
  starred: Field<boolean> | null;
  checked: Field<boolean> | null;
  /** The photo's id. A photo that was taken off leaves a field with no value. */
  photo: Field<string | null> | null;
  addedByName: string | null;
  checkedByName: string | null;
}

export interface NewItem {
  listId: string;
  id: string;
  name: string;
  /** When it was added, by the phone's clock. */
  at: number;
}

export interface ItemEdit {
  listId: string;
  itemId: string;
  /** A field that is missing or null is left as it is. */
  changes: {
    name?: string | null;
    quantity?: string | null;
    note?: string | null;
    starred?: boolean | null;
    checked?: boolean | null;
  };
  /** When it was changed, by the phone's clock. */
  at: number;
}

export async function listItems(db: Db, userId: string, listId: string): Promise<Item[]> {
  await allow(db, userId, listId);
  return forApp(db, await readItems(db, listId));
}

/** What is on a list, whoever is asking: check first that they may. */
export async function readItems(db: Db, listId: string): Promise<ItemState[]> {
  const rows = await queryAll(db, {
    KeyConditionExpression: 'pk = :list AND begins_with(sk, :item)',
    ExpressionAttributeValues: { ':list': listKey(listId).pk, ':item': 'ITEM#' },
    ConsistentRead: true,
  });
  return rows
    .filter((row) => !hasExpired(row))
    .flatMap((row) => stateOf(row, String(row.sk).slice('ITEM#'.length)) ?? [])
    .filter(({ deleted }) => !deleted);
}

/** Calls `onAdded` once it is there, unless it was already. */
export async function addItem(
  db: Db,
  userId: string,
  input: NewItem,
  onAdded: () => Promise<void> = () => Promise.resolve(),
): Promise<Item> {
  const { listId, id } = input;
  const name = tidy(validateItemName(input.name), 'ITEM_NAME');
  const stamp = stampFor(userId, input.at);
  if (!isUuid(id)) throw new UserError('ITEM_ID_INVALID');
  await allow(db, userId, listId, { type: 'addItem' });

  let isNew = false as boolean;
  const item = await changeItem(db, listId, id, (before) => {
    isNew = !before;
    if (!before)
      return applyEdit({ id, created: stamp, deleted: false, fields: {} }, { name }, stamp);
    if (before.deleted) throw new UserError('ITEM_DELETED');
    // Their own item is this same request arriving a second time.
    if (before.created.by !== userId) throw new UserError('ITEM_ID_INVALID');
    return before;
  });
  if (isNew) await onAdded();
  return only(await forApp(db, [item]));
}

/** Changes an item, checks it off or stars it. An edit older than what is there changes nothing. */
export async function editItem(db: Db, userId: string, input: ItemEdit): Promise<Item> {
  const { listId, itemId } = input;
  const changes = checkChanges(input.changes);
  const stamp = stampFor(userId, input.at);
  await allow(db, userId, listId, ...actionsFor(changes));
  if (!isUuid(itemId)) throw new UserError('ITEM_DELETED');

  const item = await changeItem(db, listId, itemId, (before) => {
    if (!before || before.deleted) throw new UserError('ITEM_DELETED');
    return applyEdit(before, changes, stamp);
  });
  return only(await forApp(db, [item]));
}

/** Deletes an item. If it has already gone, that is fine. */
export async function deleteItem(
  db: Db,
  userId: string,
  { listId, itemId }: { listId: string; itemId: string },
): Promise<string> {
  await allow(db, userId, listId, { type: 'deleteItem' });
  if (isUuid(itemId)) await changeItem(db, listId, itemId, (before) => before && marker(before));
  return itemId;
}

/**
 * Deletes those of these items that are still checked off, and gives back the ids of those now
 * gone. The app sends the ids it showed, so that clearing while offline cannot delete items that
 * were checked off later, which the person never saw.
 */
export async function clearChecked(
  db: Db,
  userId: string,
  { listId, itemIds }: { listId: string; itemIds: string[] },
): Promise<string[]> {
  await allow(db, userId, listId, { type: 'clearChecked' });
  if (itemIds.length > MAX_CLEARED) throw new UserError('TOO_MANY_ITEMS');

  const gone: string[] = [];
  const ids = [...new Set(itemIds)].filter(isUuid);
  while (ids.length > 0) {
    const cleared = await Promise.all(
      ids.splice(0, CLEAR_TOGETHER).map(async (id) => {
        const after = await changeItem(
          db,
          listId,
          id,
          (before) => before && (isChecked(before) ? marker(before) : before),
        );
        return !after || after.deleted ? [id] : [];
      }),
    );
    gone.push(...cleared.flat());
  }
  return gone;
}

/**
 * Reads an item, changes it and saves it, along with the list's counts. If someone else changed
 * it in between, starts again. A `change` that gives back the same item saves nothing.
 */
export async function changeItem<T extends ItemState | null>(
  db: Db,
  listId: string,
  itemId: string,
  change: (before: ItemState | null) => T,
): Promise<T> {
  for (let tries = 1; ; tries++) {
    const { Item: row } = await db.client.send(
      new GetCommand({
        TableName: db.tableName,
        Key: itemKey(listId, itemId),
        ConsistentRead: true,
      }),
    );
    const before = row && !hasExpired(row) ? stateOf(row, itemId) : null;
    const after = change(before);
    if (!after || JSON.stringify(after) === JSON.stringify(before)) return after;

    try {
      await save(db, listId, row, before, after);
      return after;
    } catch (error) {
      const changed = conditionFailed(error) || failedConditions(error)[0] === true;
      if (!(changed || rowsBusy(error)) || tries === MAX_TRIES) throw error;
    }
    // Longer each time, and not the same for two people who got in each other's way.
    await new Promise((resolve) => setTimeout(resolve, 2 ** tries * 5 * (1 + Math.random())));
  }
}

async function save(
  db: Db,
  listId: string,
  row: Row | undefined,
  before: ItemState | null,
  after: ItemState,
): Promise<void> {
  const version = Number(row?.version ?? 0);
  const { id, ...state } = after;
  const expiresAt = expiryOf(after, before, row);
  const put = {
    TableName: db.tableName,
    Item: {
      ...itemKey(listId, id),
      ...state,
      version: version + 1,
      ...(expiresAt !== null && { expiresAt }),
    },
    ...(row
      ? {
          ConditionExpression: 'version = :version',
          ExpressionAttributeValues: { ':version': version },
        }
      : { ConditionExpression: 'attribute_not_exists(pk)' }),
  };

  const active = Number(isActive(after)) - Number(isActive(before));
  const starred = Number(isStarred(after)) - Number(isStarred(before));
  // With the counts unchanged, the list need not be touched.
  if (active === 0 && starred === 0) {
    await db.client.send(new PutCommand(put));
    return;
  }

  try {
    await db.client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: put },
          {
            Update: {
              TableName: db.tableName,
              Key: listKey(listId),
              UpdateExpression: 'ADD activeCount :active, starredCount :starred',
              ConditionExpression:
                active > 0 ? 'attribute_exists(pk) AND activeCount < :max' : 'attribute_exists(pk)',
              ExpressionAttributeValues: {
                ':active': active,
                ':starred': starred,
                ...(active > 0 && { ':max': MAX_ACTIVE }),
              },
            },
          },
        ],
      }),
    );
  } catch (error) {
    const [itemChanged, listRefused] = failedConditions(error);
    if (itemChanged || !listRefused) throw error;
    const { Item: list } = await db.client.send(
      new GetCommand({ TableName: db.tableName, Key: listKey(listId), ConsistentRead: true }),
    );
    throw new UserError(list ? 'TOO_MANY_ITEMS' : 'LIST_NOT_FOUND');
  }
}

const isChecked = ({ fields }: ItemState): boolean => fields.checked?.value === true;
const isActive = (item: ItemState | null): boolean =>
  item !== null && !item.deleted && !isChecked(item);
const isStarred = (item: ItemState | null): boolean =>
  isActive(item) && item?.fields.starred?.value === true;

/** What is left of a deleted item. */
const marker = ({ id, created }: ItemState): ItemState => ({
  id,
  created,
  deleted: true,
  fields: {},
});

const nowInSeconds = (): number => Math.floor(Date.now() / 1000);

/** DynamoDB takes up to two days to delete a row that has expired. */
const hasExpired = ({ expiresAt }: Row): boolean =>
  typeof expiresAt === 'number' && expiresAt <= nowInSeconds();

/**
 * When the item should go, in seconds since 1970. By the server's clock, so that a phone with the
 * wrong time, or one that was offline, cannot make a checked item go at once.
 */
function expiryOf(after: ItemState, before: ItemState | null, row: Row | undefined): number | null {
  if (after.deleted) return nowInSeconds() + DELETED_KEPT_SECONDS;
  if (!isChecked(after)) return null;
  const same = JSON.stringify(after.fields.checked) === JSON.stringify(before?.fields.checked);
  return same && typeof row?.expiresAt === 'number'
    ? row.expiresAt
    : nowInSeconds() + CHECKED_KEPT_SECONDS;
}

const stateOf = (row: Row, id: string): ItemState | null => sanitizeItem({ ...row, id });

/** Adds people's names to items, for the app. */
export async function forApp(db: Db, items: ItemState[]): Promise<Item[]> {
  const checkedBy = (item: ItemState) =>
    isChecked(item) ? item.fields.checked?.stamp.by : undefined;
  const names = await displayNames(
    db,
    items.flatMap((item) => [item.created.by, checkedBy(item) ?? []].flat()),
  );
  return items.map((item) => {
    const { id, created, fields } = item;
    return {
      id,
      created,
      name: fields.name ?? null,
      quantity: fields.quantity ?? null,
      note: fields.note ?? null,
      starred: fields.starred ?? null,
      checked: fields.checked ?? null,
      photo: fields.photo ?? null,
      addedByName: names.get(created.by) ?? null,
      checkedByName: names.get(checkedBy(item) ?? '') ?? null,
    };
  });
}

/** A phone's clock may be wrong. One that is ahead would otherwise win every conflict. */
export function stampFor(userId: string, at: number): Stamp {
  if (!Number.isFinite(at)) throw new UserError('TIME_INVALID');
  return { at: Math.min(at, Date.now()), by: userId };
}

/** The changes that may be made, tidied. Anything else sent with them is dropped. */
function checkChanges(changes: ItemEdit['changes']): Partial<ItemValues> {
  const { name, quantity, note, starred, checked } = changes;
  return {
    ...(typeof name === 'string' && { name: tidy(validateItemName(name), 'ITEM_NAME') }),
    ...(typeof quantity === 'string' && {
      quantity: tidy(validateItemQuantity(quantity), 'ITEM_QUANTITY'),
    }),
    ...(typeof note === 'string' && { note: tidy(validateItemNote(note), 'ITEM_NOTE') }),
    ...(typeof starred === 'boolean' && { starred }),
    ...(typeof checked === 'boolean' && { checked }),
  };
}

function actionsFor({ starred, checked, ...text }: Partial<ItemValues>): Action[] {
  return [
    ...(Object.keys(text).length > 0 ? [{ type: 'editItem' } as const] : []),
    ...(starred !== undefined ? [{ type: 'starItem' } as const] : []),
    ...(checked !== undefined ? [{ type: 'checkItem' } as const] : []),
  ];
}

/** The tidied text, or an error such as ITEM_NAME_TOO_LONG. */
function tidy(result: NameResult, what: string): string {
  if (!result.ok)
    throw new UserError(`${what}_${result.error === 'required' ? 'REQUIRED' : 'TOO_LONG'}`);
  return result.name;
}

export function only<T>(values: T[]): T {
  const [value] = values;
  if (value === undefined) throw new Error('Expected one value');
  return value;
}
