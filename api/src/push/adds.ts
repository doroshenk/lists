import { DeleteCommand, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { conditionFailed, type Db } from '../graphql/db';
import { addsKey } from '../graphql/keys';

const KEPT_SECONDS = 24 * 60 * 60;
/** How the names of the counts start. A person's id comes after. */
const COUNT = 'by#';

/** Notes that someone added an item, for people to hear about later. Gives back when. */
export async function noteAdd(db: Db, listId: string, userId: string): Promise<number> {
  const now = Date.now();
  await db.client.send(
    new UpdateCommand({
      TableName: db.tableName,
      Key: addsKey(listId),
      UpdateExpression: 'ADD #count :one SET lastAt = :now, expiresAt = :later',
      ExpressionAttributeNames: { '#count': `${COUNT}${userId}` },
      ExpressionAttributeValues: {
        ':one': 1,
        ':now': now,
        ':later': Math.floor(now / 1000) + KEPT_SECONDS,
      },
    }),
  );
  return now;
}

/**
 * How many items each person has added since people last heard, if none has been added since `at`.
 * Whoever asks must tell people, as it is given only once.
 */
export async function takeAdds(
  db: Db,
  listId: string,
  at: number,
): Promise<Map<string, number> | undefined> {
  const place = { TableName: db.tableName, Key: addsKey(listId) };
  const { Item } = await db.client.send(new GetCommand({ ...place, ConsistentRead: true }));
  if (Item?.lastAt !== at) return undefined;
  try {
    await db.client.send(
      new DeleteCommand({
        ...place,
        ConditionExpression: 'lastAt = :at',
        ExpressionAttributeValues: { ':at': at },
      }),
    );
  } catch (error) {
    if (conditionFailed(error)) return undefined;
    throw error;
  }
  return new Map(
    Object.entries(Item)
      .filter(([name]) => name.startsWith(COUNT))
      .map(([name, count]) => [name.slice(COUNT.length), Number(count)]),
  );
}
