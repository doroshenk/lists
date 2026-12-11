import { DeleteCommand, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { conditionFailed, type Db } from '../graphql/db';
import { addsKey } from '../graphql/keys';

const KEPT_SECONDS = 24 * 60 * 60;
/** How the names of the counts start. A person's id comes after. */
const COUNT = 'by#';

/**
 * Notes that someone added an item, for people to hear about later. Two adds at once may get here
 * in either order. Each either counts itself and says it was the last, in one write, or, if a later
 * one already has, only counts itself, while that later one is still waiting to be told.
 */
export async function noteAdd(db: Db, listId: string, userId: string, at: number): Promise<void> {
  const write = (last: boolean) =>
    db.client.send(
      new UpdateCommand({
        TableName: db.tableName,
        Key: addsKey(listId),
        UpdateExpression: `ADD #count :one SET expiresAt = :later${last ? ', lastAt = :at' : ''}`,
        ConditionExpression: last
          ? 'attribute_not_exists(lastAt) OR lastAt < :at'
          : 'lastAt >= :at',
        ExpressionAttributeNames: { '#count': `${COUNT}${userId}` },
        ExpressionAttributeValues: {
          ':one': 1,
          ':at': at,
          ':later': Math.floor(at / 1000) + KEPT_SECONDS,
        },
      }),
    );
  // Each try fails only if another write got in first, so this ends.
  for (;;) {
    for (const last of [true, false]) {
      try {
        await write(last);
        return;
      } catch (error) {
        if (!conditionFailed(error)) throw error;
      }
    }
  }
}

/** How many items each person has added since people last heard, if none has been since `at`. */
export async function readAdds(
  db: Db,
  listId: string,
  at: number,
): Promise<Map<string, number> | undefined> {
  const { Item } = await db.client.send(
    new GetCommand({ TableName: db.tableName, Key: addsKey(listId), ConsistentRead: true }),
  );
  if (Item?.lastAt !== at) return undefined;
  return new Map(
    Object.entries(Item)
      .filter(([name]) => name.startsWith(COUNT))
      .map(([name, count]) => [name.slice(COUNT.length), Number(count)]),
  );
}

/** Starts counting again, as people are about to hear. False if it is not for the caller to say. */
export async function forgetAdds(db: Db, listId: string, at: number): Promise<boolean> {
  try {
    await db.client.send(
      new DeleteCommand({
        TableName: db.tableName,
        Key: addsKey(listId),
        ConditionExpression: 'lastAt = :at',
        ExpressionAttributeValues: { ':at': at },
      }),
    );
    return true;
  } catch (error) {
    if (conditionFailed(error)) return false;
    throw error;
  }
}
