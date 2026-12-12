import { PutCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { roleIn } from './access';
import { deleteAll, failedConditions, keyOf, queryAll, type Db } from './db';
import { UserError } from './errors';
import { deletedKey, listKey, memberKey, profileKey } from './keys';
import { deleteList, listIdsOf, memberId, readList, removeFromList } from './lists';
import { deleteInvitesFrom, leaveList, transferOwnership } from './members';
import { forgetOwner } from './push';

const ATTEMPTS = 3;
/** Longer than a sign-in lasts (infra/src/auth-stack.ts), which deleting the account does not end. */
const REMEMBER_SECONDS = 24 * 60 * 60;

/**
 * Deletes someone's account, and everything about them but the items they added to lists that
 * other people are on. If it stops half way, they can still sign in and send it again to finish.
 */
export async function deleteAccount(
  db: Db,
  userId: string,
  deleteUser: () => Promise<void>,
  now = Date.now(),
): Promise<boolean> {
  // First, so that nothing new of theirs is made meanwhile: the handler refuses them.
  const deleted = deletedKey(userId);
  await db.client.send(
    new PutCommand({
      TableName: db.tableName,
      Item: { ...deleted, expiresAt: Math.floor(now / 1000) + REMEMBER_SECONDS },
    }),
  );
  for (const listId of await listIdsOf(db, userId)) await leave(db, userId, listId);
  const rows = await queryAll(db, {
    KeyConditionExpression: 'pk = :user',
    ExpressionAttributeValues: { ':user': profileKey(userId).pk },
    ConsistentRead: true,
  });
  // Before their own rows, so that sending it again still finds the phones.
  for (const { sk } of rows)
    if (String(sk).startsWith('PUSH#'))
      await forgetOwner(db, userId, String(sk).slice('PUSH#'.length));
  await deleteAll(db, rows.filter(({ sk }) => sk !== deleted.sk).map(keyOf));
  await deleteUser();
  return true;
}

/** Takes them off a list for good, whoever's it is. */
async function leave(db: Db, userId: string, listId: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await tryToLeave(db, userId, listId);
      return;
    } catch (error) {
      // Someone may have left, or been given the list, since it was read.
      if (!(error instanceof UserError) || attempt === ATTEMPTS) throw error;
    }
  }
}

async function tryToLeave(db: Db, userId: string, listId: string): Promise<void> {
  const { details, members } = await readList(db, listId);
  const isMe = (row: (typeof members)[number]) => memberId(row) === userId;
  const me = members.find(isMe);
  // The index can be a moment behind.
  if (!me) return;

  const isOwner = roleIn(me) === 'owner';
  const [heir] = members
    .filter((row) => !isMe(row))
    .sort((a, b) => Number(a.joinedAt) - Number(b.joinedAt));
  // Deleting it finishes the job if that had already been started.
  if (isOwner && (!heir || !details)) {
    await deleteList(db, userId, listId);
    return;
  }
  if (!details) {
    await removeFromList(db, listId, userId);
    return;
  }
  await deleteInvitesFrom(db, userId, listId);
  // Their place may say they own it while the list names someone else. Then it is not theirs
  // to give, and they leave it as the member they should be.
  if (isOwner && details.ownerId !== userId) await makeMember(db, userId, listId);
  else if (isOwner && heir)
    await transferOwnership(db, userId, { listId, memberId: memberId(heir) });
  await leaveList(db, userId, listId);
}

/** Puts right someone's place on a list that names someone else as its owner. */
async function makeMember(db: Db, userId: string, listId: string): Promise<void> {
  try {
    await db.client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            ConditionCheck: {
              TableName: db.tableName,
              Key: listKey(listId),
              ConditionExpression: 'ownerId <> :me',
              ExpressionAttributeValues: { ':me': userId },
            },
          },
          {
            Update: {
              TableName: db.tableName,
              Key: memberKey(listId, userId),
              UpdateExpression: 'SET #role = :member',
              ConditionExpression: '#role = :owner',
              ExpressionAttributeNames: { '#role': 'role' },
              ExpressionAttributeValues: { ':member': 'member', ':owner': 'owner' },
            },
          },
        ],
      }),
    );
  } catch (error) {
    // It has changed since it was read, so leaving fails, and the next attempt reads it again.
    if (failedConditions(error).length === 0) throw error;
  }
}
