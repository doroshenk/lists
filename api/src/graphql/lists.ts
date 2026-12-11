import {
  DeleteCommand,
  GetCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { can, isListIcon, validateListName, type Action, type Role } from '@lists/shared';
import {
  conditionFailed,
  deleteAll,
  failedConditions,
  getAll,
  keyOf,
  queryAll,
  type Db,
  type Row,
} from './db';
import { UserError } from './errors';
import { byUser, listKey, memberKey, profileKey } from './keys';

const MAX_LISTS = 50;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface NewList {
  id: string;
  name: string;
  icon: string;
}

export interface Member {
  id: string;
  displayName: string | null;
  role: Role;
}

export interface List {
  id: string;
  name: string;
  icon: string;
  /** The role of whoever is asking. */
  role: Role;
  activeCount: number;
  starredCount: number;
  members: Member[];
}

/** Every list someone is on, in the order they joined them. */
export async function listMine(db: Db, userId: string): Promise<List[]> {
  const places = await queryAll(db, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :user AND begins_with(gsi1sk, :list)',
    ExpressionAttributeValues: { ':user': byUser(userId, 'any').gsi1pk, ':list': 'LIST#' },
  });
  return loadLists(
    db,
    userId,
    places.map(({ gsi1sk }) => String(gsi1sk).slice('LIST#'.length)),
  );
}

export async function createList(db: Db, userId: string, input: NewList): Promise<List> {
  const { id } = input;
  const name = checkName(input.name);
  const icon = checkIcon(input.icon);
  if (!UUID.test(id)) throw new UserError('LIST_ID_INVALID');

  const now = Date.now();
  try {
    await db.client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: db.tableName,
              Item: {
                ...listKey(id),
                name,
                icon,
                ownerId: userId,
                createdAt: now,
                memberCount: 1,
                activeCount: 0,
                starredCount: 0,
              },
              ConditionExpression: 'attribute_not_exists(pk)',
            },
          },
          {
            Put: {
              TableName: db.tableName,
              Item: {
                ...memberKey(id, userId),
                ...byUser(userId, id),
                role: 'owner',
                joinedAt: now,
              },
              // It is there without the list only while the list is being deleted.
              ConditionExpression: 'attribute_not_exists(pk)',
            },
          },
          {
            Update: {
              TableName: db.tableName,
              Key: profileKey(userId),
              UpdateExpression: 'ADD listCount :one',
              ConditionExpression: 'attribute_not_exists(listCount) OR listCount < :max',
              ExpressionAttributeValues: { ':one': 1, ':max': MAX_LISTS },
            },
          },
        ],
      }),
    );
  } catch (error) {
    const [listExists, memberExists, atLimit] = failedConditions(error);
    if (listExists || memberExists) {
      // Their own list is this same request arriving a second time.
      const [list] = await loadLists(db, userId, [id]);
      if (list?.role !== 'owner') throw new UserError('LIST_ID_INVALID');
      return list;
    }
    if (atLimit) throw new UserError('TOO_MANY_LISTS');
    throw error;
  }
  return loadList(db, userId, id);
}

export async function renameList(
  db: Db,
  userId: string,
  listId: string,
  input: string,
): Promise<List> {
  const name = checkName(input);
  await allow(db, userId, listId, { type: 'renameList' });
  await changeList(db, listId, 'name', name);
  return loadList(db, userId, listId);
}

export async function setListIcon(
  db: Db,
  userId: string,
  listId: string,
  input: string,
): Promise<List> {
  const icon = checkIcon(input);
  await allow(db, userId, listId, { type: 'changeListIcon' });
  await changeList(db, listId, 'icon', icon);
  return loadList(db, userId, listId);
}

/**
 * Deletes a list and everything on it. If it stops half way, nobody sees the list any more, and
 * the owner can send it again to finish: their own place on the list goes last.
 */
export async function deleteList(db: Db, userId: string, listId: string): Promise<string> {
  await allow(db, userId, listId, { type: 'deleteList' });

  // With this row gone, nothing new can be added to the list.
  try {
    await db.client.send(
      new DeleteCommand({
        TableName: db.tableName,
        Key: listKey(listId),
        ConditionExpression: 'attribute_not_exists(pk) OR ownerId = :user',
        ExpressionAttributeValues: { ':user': userId },
      }),
    );
  } catch (error) {
    // They gave the list to someone else a moment ago.
    if (conditionFailed(error)) throw new UserError('NOT_ALLOWED');
    throw error;
  }

  const { pk } = listKey(listId);
  const rows = await queryAll(db, {
    KeyConditionExpression: 'pk = :list',
    ExpressionAttributeValues: { ':list': pk },
    ConsistentRead: true,
  });
  const invites = await queryAll(db, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :list AND begins_with(gsi1sk, :invite)',
    ExpressionAttributeValues: { ':list': pk, ':invite': 'INVITE#' },
  });

  const others = rows
    .filter(isMember)
    .map(memberId)
    .filter((id) => id !== userId);
  for (const id of others) await removeFromList(db, listId, id);
  const rest = rows.filter((row) => !isMember(row));
  await deleteAll(db, [...rest, ...invites].map(keyOf));
  await removeFromList(db, listId, userId);
  return listId;
}

/** Takes away someone's place on a list, which then no longer counts towards their 50. */
async function removeFromList(db: Db, listId: string, userId: string): Promise<void> {
  const place = { TableName: db.tableName, Key: memberKey(listId, userId) };
  try {
    await db.client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Delete: { ...place, ConditionExpression: 'attribute_exists(pk)' } },
          {
            Update: {
              TableName: db.tableName,
              Key: profileKey(userId),
              UpdateExpression: 'SET listCount = listCount - :one',
              ConditionExpression: 'listCount >= :one',
              ExpressionAttributeValues: { ':one': 1 },
            },
          },
        ],
      }),
    );
  } catch (error) {
    const [alreadyGone, noCount] = failedConditions(error);
    if (alreadyGone) return;
    if (!noCount) throw error;
    // Their account has been deleted.
    await db.client.send(new DeleteCommand(place));
  }
}

/** Lets someone carry on only if their role on the list allows it. */
async function allow(db: Db, userId: string, listId: string, action: Action): Promise<void> {
  if (!UUID.test(listId)) throw new UserError('LIST_NOT_FOUND');
  const { Item } = await db.client.send(
    new GetCommand({
      TableName: db.tableName,
      Key: memberKey(listId, userId),
      ConsistentRead: true,
    }),
  );
  const role = roleIn(Item);
  // Someone who is not on a list is not told whether it exists.
  if (!role) throw new UserError('LIST_NOT_FOUND');
  if (!can(role, action)) throw new UserError('NOT_ALLOWED');
}

async function changeList(
  db: Db,
  listId: string,
  field: 'name' | 'icon',
  value: string,
): Promise<void> {
  try {
    await db.client.send(
      new UpdateCommand({
        TableName: db.tableName,
        Key: listKey(listId),
        UpdateExpression: 'SET #field = :value',
        ConditionExpression: 'attribute_exists(pk)',
        ExpressionAttributeNames: { '#field': field },
        ExpressionAttributeValues: { ':value': value },
      }),
    );
  } catch (error) {
    if (conditionFailed(error)) throw new UserError('LIST_NOT_FOUND');
    throw error;
  }
}

async function loadList(db: Db, userId: string, listId: string): Promise<List> {
  const [list] = await loadLists(db, userId, [listId]);
  if (!list) throw new UserError('LIST_NOT_FOUND');
  return list;
}

/** Those of these lists that exist and that this person is on, in the order they joined them. */
async function loadLists(db: Db, userId: string, listIds: string[]): Promise<List[]> {
  const loaded = await Promise.all(
    listIds.map(async (id) => {
      // `sk` from MEMBER# to META is the members and then the list itself.
      const rows = await queryAll(db, {
        KeyConditionExpression: 'pk = :list AND sk BETWEEN :first AND :last',
        ExpressionAttributeValues: {
          ':list': listKey(id).pk,
          ':first': 'MEMBER#',
          ':last': listKey(id).sk,
        },
        ConsistentRead: true,
      });
      const details = rows.find((row) => !isMember(row));
      const members = rows.filter(isMember);
      const me = members.find((row) => memberId(row) === userId);
      const role = roleIn(me);
      return details && me && role
        ? [{ id, details, members, role, joinedAt: Number(me.joinedAt) }]
        : [];
    }),
  );
  const lists = loaded.flat().sort((a, b) => a.joinedAt - b.joinedAt);

  const people = new Set(lists.flatMap(({ members }) => members.map(memberId)));
  const names = new Map<unknown, unknown>();
  for (const { pk, displayName } of await getAll(db, [...people].map(profileKey)))
    names.set(pk, displayName);

  return lists.map(({ id, details, members, role }) => ({
    id,
    name: String(details.name),
    icon: String(details.icon),
    role,
    activeCount: Number(details.activeCount),
    starredCount: Number(details.starredCount),
    members: members.sort(ownerThenOldest).map((row) => {
      const displayName = names.get(profileKey(memberId(row)).pk);
      return {
        id: memberId(row),
        displayName: typeof displayName === 'string' ? displayName : null,
        role: roleIn(row) ?? 'member',
      };
    }),
  }));
}

const isMember = ({ sk }: Row): boolean => String(sk).startsWith('MEMBER#');
const memberId = ({ sk }: Row): string => String(sk).slice('MEMBER#'.length);

const roleIn = (row: Row | undefined): Role | null =>
  row?.role === 'owner' || row?.role === 'member' ? row.role : null;

const ownerThenOldest = (a: Row, b: Row): number =>
  Number(b.role === 'owner') - Number(a.role === 'owner') ||
  Number(a.joinedAt) - Number(b.joinedAt);

function checkName(input: string): string {
  const result = validateListName(input);
  if (!result.ok)
    throw new UserError(result.error === 'required' ? 'LIST_NAME_REQUIRED' : 'LIST_NAME_TOO_LONG');
  return result.name;
}

function checkIcon(icon: string): string {
  if (!isListIcon(icon)) throw new UserError('LIST_ICON_INVALID');
  return icon;
}
