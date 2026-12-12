import { createHash, randomBytes } from 'node:crypto';
import { DeleteCommand, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { allow } from './access';
import { failedConditions, queryAll, untilFree, type Db, type Row } from './db';
import { UserError } from './errors';
import { byUser, inviteKey, listInvites, listKey, memberKey, profileKey } from './keys';
import {
  loadList,
  MAX_LISTS,
  memberId,
  membersForApp,
  readList,
  type List,
  type Member,
} from './lists';
import { displayNames } from './profile';

export const MAX_MEMBERS = 20;
const LASTS_MS = 7 * 24 * 60 * 60 * 1000;

/** What members are told about an invite nobody has answered yet. */
export interface Invite {
  /** The hash of its token, which is no use for getting in. */
  id: string;
  /** Null for a former member. */
  sentByName: string | null;
  sentByMe: boolean;
  /** In ms since 1970, by the server's clock. */
  createdAt: number;
  expiresAt: number;
}

export interface NewInvite {
  invite: Invite;
  /** Goes in the link. It is not kept, so this is the only chance to see it. */
  token: string;
}

/** What someone with an invite's link is told about it. */
export interface ReceivedInvite {
  listId: string;
  listName: string;
  icon: string;
  activeCount: number;
  members: Member[];
  /** Null for a former member. */
  sentByName: string | null;
  expiresAt: number;
  alreadyMember: boolean;
}

export const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');

const isHash = (id: string): boolean => /^[0-9a-f]{64}$/.test(id);

export async function createInvite(db: Db, userId: string, listId: string): Promise<NewInvite> {
  await allow(db, userId, listId, { type: 'invite' });

  const token = randomBytes(32).toString('base64url');
  const id = hashOf(token);
  const createdAt = Date.now();
  const row = {
    ...inviteKey(id),
    ...listInvites(listId, id),
    sentBy: userId,
    createdAt,
    expiresAt: Math.floor((createdAt + LASTS_MS) / 1000),
  };
  try {
    await untilFree(() =>
      db.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              ConditionCheck: {
                TableName: db.tableName,
                Key: listKey(listId),
                ConditionExpression: 'attribute_exists(pk) AND memberCount < :max',
                ExpressionAttributeValues: { ':max': MAX_MEMBERS },
              },
            },
            {
              ConditionCheck: {
                TableName: db.tableName,
                Key: memberKey(listId, userId),
                ConditionExpression: 'attribute_exists(pk)',
              },
            },
            { Put: { TableName: db.tableName, Item: row } },
          ],
        }),
      ),
    );
  } catch (error) {
    const [listRefused, notMember] = failedConditions(error);
    if (notMember) throw new UserError('LIST_NOT_FOUND');
    if (!listRefused) throw error;
    const { Item: list } = await db.client.send(
      new GetCommand({ TableName: db.tableName, Key: listKey(listId), ConsistentRead: true }),
    );
    throw new UserError(list ? 'TOO_MANY_MEMBERS' : 'LIST_NOT_FOUND');
  }

  const names = await displayNames(db, [userId]);
  return { token, invite: forApp(row, userId, names) };
}

/** The invites to a list that nobody has answered yet, oldest first. */
export async function listPendingInvites(
  db: Db,
  userId: string,
  listId: string,
): Promise<Invite[]> {
  await allow(db, userId, listId);
  const found = await queryAll(db, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :list AND begins_with(gsi1sk, :invite)',
    ExpressionAttributeValues: { ':list': listKey(listId).pk, ':invite': 'INVITE#' },
  });
  const rows = found.filter(isLive).sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
  const names = await displayNames(
    db,
    rows.map(({ sentBy }) => String(sentBy)),
  );
  return rows.map((row) => forApp(row, userId, names));
}

/** Stops an invite's link working. If it has already gone, that is fine. */
export async function revokeInvite(
  db: Db,
  userId: string,
  { listId, inviteId }: { listId: string; inviteId: string },
): Promise<string> {
  await allow(db, userId, listId);
  if (!isHash(inviteId)) return inviteId;

  const Key = inviteKey(inviteId);
  const { Item: row } = await db.client.send(
    new GetCommand({ TableName: db.tableName, Key, ConsistentRead: true }),
  );
  if (row?.gsi1pk !== listKey(listId).pk) return inviteId;
  await allow(db, userId, listId, { type: 'revokeInvite', sentByActor: row.sentBy === userId });
  await db.client.send(new DeleteCommand({ TableName: db.tableName, Key }));
  return inviteId;
}

export async function readInvite(db: Db, userId: string, token: string): Promise<ReceivedInvite> {
  const { row, listId } = await findInvite(db, token);
  const { details, members } = await readList(db, listId);
  if (!details) throw new UserError('INVITE_NOT_FOUND');
  const ids = members.map(memberId);
  const names = await displayNames(db, [...ids, String(row.sentBy)]);
  return {
    listId,
    listName: String(details.name),
    icon: String(details.icon),
    activeCount: Number(details.activeCount),
    members: membersForApp(members, names),
    sentByName: names.get(String(row.sentBy)) ?? null,
    expiresAt: Number(row.expiresAt) * 1000,
    alreadyMember: ids.includes(userId),
  };
}

/** Puts someone on a list, and uses up the invite, both or neither. */
export async function acceptInvite(db: Db, userId: string, token: string): Promise<List> {
  const { listId } = await findInvite(db, token);
  const now = Date.now();
  try {
    await untilFree(() =>
      db.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Delete: {
                TableName: db.tableName,
                Key: inviteKey(hashOf(token)),
                ConditionExpression: 'attribute_exists(pk)',
              },
            },
            {
              Put: {
                TableName: db.tableName,
                Item: {
                  ...memberKey(listId, userId),
                  ...byUser(userId, listId),
                  role: 'member',
                  joinedAt: now,
                },
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            {
              Update: {
                TableName: db.tableName,
                Key: listKey(listId),
                UpdateExpression: 'ADD memberCount :one',
                ConditionExpression: 'attribute_exists(pk) AND memberCount < :max',
                ExpressionAttributeValues: { ':one': 1, ':max': MAX_MEMBERS },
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
      ),
    );
  } catch (error) {
    const [inviteGone, alreadyMember, listRefused, tooManyLists] = failedConditions(error);
    if (inviteGone) throw new UserError('INVITE_NOT_FOUND');
    if (alreadyMember) throw new UserError('ALREADY_MEMBER');
    if (listRefused) {
      const { details } = await readList(db, listId);
      throw new UserError(details ? 'TOO_MANY_MEMBERS' : 'INVITE_NOT_FOUND');
    }
    if (tooManyLists) throw new UserError('TOO_MANY_LISTS');
    throw error;
  }
  return loadList(db, userId, listId);
}

/** Closes an invite. If it has already gone, that is fine. */
export async function declineInvite(db: Db, userId: string, token: string): Promise<true> {
  const Key = inviteKey(hashOf(token));
  const { Item: row } = await db.client.send(
    new GetCommand({ TableName: db.tableName, Key, ConsistentRead: true }),
  );
  if (!row) return true;
  // It is not theirs to close: they may have opened the link they are about to send. Those on the
  // list revoke invites instead, which checks whose they are.
  const { members } = await readList(db, listIdOf(row));
  if (members.map(memberId).includes(userId)) throw new UserError('ALREADY_MEMBER');
  await db.client.send(new DeleteCommand({ TableName: db.tableName, Key }));
  return true;
}

async function findInvite(db: Db, token: string): Promise<{ row: Row; listId: string }> {
  const { Item: row } = await db.client.send(
    new GetCommand({
      TableName: db.tableName,
      Key: inviteKey(hashOf(token)),
      ConsistentRead: true,
    }),
  );
  if (!row || !isLive(row)) throw new UserError('INVITE_NOT_FOUND');
  return { row, listId: listIdOf(row) };
}

/** DynamoDB takes up to two days to delete a row that has expired. */
const isLive = ({ expiresAt }: Row): boolean => Number(expiresAt) * 1000 > Date.now();

const listIdOf = ({ gsi1pk }: Row): string => String(gsi1pk).slice('LIST#'.length);

const forApp = (row: Row, userId: string, names: Map<string, string>): Invite => ({
  id: String(row.pk).slice('INVITE#'.length),
  sentByName: names.get(String(row.sentBy)) ?? null,
  sentByMe: row.sentBy === userId,
  createdAt: Number(row.createdAt),
  expiresAt: Number(row.expiresAt) * 1000,
});
