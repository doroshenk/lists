import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { conditionFailed, type Db } from './db';

const HOUR = 3_600_000;
/** Long enough that the admin panel can say someone has not been back for a year. */
const KEEP = 366 * 24 * HOUR;

/**
 * Makes a function that notes when someone was last active, for the admin panel. It writes at most
 * once an hour for each person: this copy of the function remembers when it last did, and the
 * write itself is skipped if another copy did within the hour. It never fails a request.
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
        new UpdateCommand({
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
        }),
      );
    } catch (error) {
      if (!conditionFailed(error)) console.error('Could not note activity', error);
    }
  };
}
