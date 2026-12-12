import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { failedConditions, type Db } from './db';
import { deletedKey } from './keys';

const HOUR = 3_600_000;
/** Long enough that the admin panel can say someone has not been back for a year. */
const KEEP = 366 * 24 * HOUR;

/**
 * Makes a function that notes when someone was last active, for the admin panel. It writes at most
 * once an hour for each person: this copy of the function remembers when it last did, and the
 * write itself is skipped if another copy did within the hour, or if the account is deleted. It
 * never fails a request.
 */
export function makeNoteActive(now: () => number = Date.now) {
  const noted = new Map<string, number>();
  return async (db: Db, userId: string): Promise<void> => {
    const at = now();
    const last = noted.get(userId);
    if (last !== undefined && at - last < HOUR) return;
    noted.set(userId, at);
    try {
      await db.client.send(
        new TransactWriteCommand({
          TransactItems: [
            // Not for an account being deleted, whose sign-in lasts an hour: the row would stay.
            {
              ConditionCheck: {
                TableName: db.tableName,
                Key: deletedKey(userId),
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            {
              Update: {
                TableName: db.tableName,
                Key: { pk: `USER#${userId}`, sk: 'ACTIVE' },
                UpdateExpression: 'SET #at = :at, expiresAt = :expiresAt',
                ConditionExpression: 'attribute_not_exists(#at) OR #at <= :hourAgo',
                ExpressionAttributeNames: { '#at': 'at' },
                ExpressionAttributeValues: {
                  ':at': at,
                  ':hourAgo': at - HOUR,
                  ':expiresAt': Math.floor((at + KEEP) / 1000),
                },
              },
            },
          ],
        }),
      );
    } catch (error) {
      // Another copy wrote within the hour, or the account is deleted: either way, nothing to do.
      if (failedConditions(error).some(Boolean)) return;
      console.error('Could not note activity', error);
      noted.delete(userId);
    }
  };
}
