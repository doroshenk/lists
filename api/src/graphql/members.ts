import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { allow } from './access';
import { deleteAll, failedConditions, keyOf, queryAll, untilFree, type Db } from './db';
import { UserError } from './errors';
import { listKey, memberKey, profileKey } from './keys';
import { loadList, type List } from './lists';

interface Member {
  listId: string;
  memberId: string;
}

/** Takes someone else off a list. If they are not on it, that is fine. */
export async function removeMember(
  db: Db,
  userId: string,
  { listId, memberId }: Member,
): Promise<string> {
  await allow(db, userId, listId, { type: 'removeMember', targetIsActor: memberId === userId });
  if (!isUsable(memberId)) return memberId;

  await takeOff(db, listId, memberId, {
    ConditionExpression: 'ownerId = :owner',
    ExpressionAttributeValues: { ':owner': userId },
  });
  // Otherwise a link they had not sent yet would let them back in.
  await deleteInvitesFrom(db, memberId, listId);
  return memberId;
}

/** Revokes every invite to a list that this person sent. */
export async function deleteInvitesFrom(db: Db, userId: string, listId: string): Promise<void> {
  const invites = await queryAll(db, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :list AND begins_with(gsi1sk, :invite)',
    ExpressionAttributeValues: { ':list': listKey(listId).pk, ':invite': 'INVITE#' },
  });
  await deleteAll(db, invites.filter(({ sentBy }) => sentBy === userId).map(keyOf));
}

export async function leaveList(db: Db, userId: string, listId: string): Promise<string> {
  await allow(db, userId, listId, { type: 'leaveList' });
  await takeOff(db, listId, userId, { ConditionExpression: 'attribute_exists(pk)' });
  return listId;
}

/** Makes someone else on the list its owner, and the owner a member. */
export async function transferOwnership(
  db: Db,
  userId: string,
  { listId, memberId }: Member,
): Promise<List> {
  await allow(db, userId, listId, {
    type: 'transferOwnership',
    targetIsActor: memberId === userId,
  });
  if (!isUsable(memberId)) throw new UserError('MEMBER_NOT_FOUND');

  const setRole = (id: string, from: string, to: string) => ({
    Update: {
      TableName: db.tableName,
      Key: memberKey(listId, id),
      UpdateExpression: 'SET #role = :to',
      ConditionExpression: '#role = :from',
      ExpressionAttributeNames: { '#role': 'role' },
      ExpressionAttributeValues: { ':from': from, ':to': to },
    },
  });
  try {
    await untilFree(() =>
      db.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: db.tableName,
                Key: listKey(listId),
                UpdateExpression: 'SET ownerId = :to',
                ConditionExpression: 'ownerId = :from',
                ExpressionAttributeValues: { ':from': userId, ':to': memberId },
              },
            },
            setRole(userId, 'owner', 'member'),
            setRole(memberId, 'member', 'owner'),
          ],
        }),
      ),
    );
  } catch (error) {
    const [notOwner, notOwnerEither, notMember] = failedConditions(error);
    if (notOwner || notOwnerEither) throw new UserError('NOT_ALLOWED');
    if (notMember) throw new UserError('MEMBER_NOT_FOUND');
    throw error;
  }
  return loadList(db, userId, listId);
}

/**
 * Takes a member off a list, which then no longer counts towards their 50, nor they towards its
 * 20. Does nothing if they are not on it.
 */
async function takeOff(
  db: Db,
  listId: string,
  memberId: string,
  /** What must be so about the list. */
  condition: { ConditionExpression: string; ExpressionAttributeValues?: Record<string, unknown> },
): Promise<void> {
  const place = { TableName: db.tableName, Key: memberKey(listId, memberId) };
  const list = {
    TableName: db.tableName,
    Key: listKey(listId),
    UpdateExpression: 'ADD memberCount :less',
    ConditionExpression: condition.ConditionExpression,
    ExpressionAttributeValues: { ...condition.ExpressionAttributeValues, ':less': -1 },
  };
  const profile = {
    TableName: db.tableName,
    Key: profileKey(memberId),
    UpdateExpression: 'ADD listCount :less',
    ConditionExpression: 'listCount >= :one',
    ExpressionAttributeValues: { ':less': -1, ':one': 1 },
  };
  const write = (withProfile: boolean) =>
    untilFree(() =>
      db.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Delete: {
                ...place,
                ConditionExpression: '#role = :member',
                ExpressionAttributeNames: { '#role': 'role' },
                ExpressionAttributeValues: { ':member': 'member' },
              },
            },
            { Update: list },
            ...(withProfile ? [{ Update: profile }] : []),
          ],
        }),
      ),
    );

  try {
    try {
      await write(true);
    } catch (error) {
      const [notMember, listRefused, noCount] = failedConditions(error);
      if (notMember || listRefused || !noCount) throw error;
      // Their account has been deleted.
      await write(false);
    }
  } catch (error) {
    const [notMember, listRefused] = failedConditions(error);
    if (!notMember && !listRefused) throw error;
    const read = async (Key: Record<string, string>) =>
      (await db.client.send(new GetCommand({ TableName: db.tableName, Key, ConsistentRead: true })))
        .Item;
    if (!(await read(listKey(listId)))) throw new UserError('LIST_NOT_FOUND');
    // They are the owner now, or whoever is removing them is not.
    if (listRefused || (await read(place.Key))) throw new UserError('NOT_ALLOWED');
  }
}

/** Ids go into keys, which some text cannot. Nobody has an id like that. */
const isUsable = (id: string): boolean => id !== '' && !id.includes('#');
