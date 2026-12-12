import { createHash } from 'node:crypto';
import { DeleteCommand, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { conditionFailed, deleteAll, keyOf, queryAll, type Db } from './db';
import { UserError } from './errors';
import { byPhone, phoneOwnerKey, profileKey, pushKey, pushPk } from './keys';

/** Most phones one person can get push notifications on. */
const MAX_PHONES = 10;
const MAX_ADDRESS = 1000;

/** What a browser says it needs to be sent push notifications. */
export interface PushSubscription {
  /** Where to send them, at its maker's push service. */
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * The push services of each browser. Someone could send any address, and the API would later make
 * requests to it.
 */
const SERVICES =
  /^(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/;

/** Sends this phone push notifications from now on, for this person and nobody else. */
export async function savePushSubscription(
  db: Db,
  userId: string,
  { endpoint, p256dh, auth }: PushSubscription,
): Promise<boolean> {
  if (!isPushAddress(endpoint) || !holds(p256dh, 65) || !holds(auth, 16))
    throw new UserError('PUSH_INVALID');

  const phone = idOf(endpoint);
  const mine = pushKey(userId, phone);
  // Whoever was signed in on it before did not sign out. The owner row says who, at once; the
  // index may lag a moment behind, but also finds phones saved before there were owner rows.
  const { Item: owner } = await db.client.send(
    new GetCommand({ TableName: db.tableName, Key: phoneOwnerKey(phone), ConsistentRead: true }),
  );
  const savedBefore = await queryAll(db, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :phone',
    ExpressionAttributeValues: { ':phone': pushPk(phone) },
  });
  const before = savedBefore.map(keyOf);
  if (typeof owner?.userId === 'string') before.push(pushKey(owner.userId, phone));
  const others = new Map(
    before.filter(({ pk }) => pk !== mine.pk).map((key) => [`${key.pk} ${key.sk}`, key]),
  );
  await deleteAll(db, [...others.values()]);
  await db.client.send(
    new PutCommand({ TableName: db.tableName, Item: { ...phoneOwnerKey(phone), userId } }),
  );
  await db.client.send(
    new PutCommand({
      TableName: db.tableName,
      Item: { ...mine, ...byPhone(userId, phone), endpoint, p256dh, auth, savedAt: Date.now() },
    }),
  );

  const phones = await queryAll(db, {
    KeyConditionExpression: 'pk = :user AND begins_with(sk, :push)',
    ExpressionAttributeValues: { ':user': profileKey(userId).pk, ':push': 'PUSH#' },
    ConsistentRead: true,
  });
  // This phone stays, even if others were saved at the same moment.
  const rest = phones.filter(({ sk }) => sk !== mine.sk);
  rest.sort((a, b) => Number(b.savedAt) - Number(a.savedAt));
  const dropped = rest.slice(MAX_PHONES - 1).map(keyOf);
  await deleteAll(db, dropped);
  for (const { sk } of dropped) await forgetOwner(db, userId, sk.slice('PUSH#'.length));
  return true;
}

export async function removePushSubscription(
  db: Db,
  userId: string,
  endpoint: string,
): Promise<boolean> {
  const phone = idOf(endpoint);
  await db.client.send(new DeleteCommand({ TableName: db.tableName, Key: pushKey(userId, phone) }));
  await forgetOwner(db, userId, phone);
  return true;
}

/** Forgets that this person is signed in on a phone, unless someone else is now. */
export async function forgetOwner(db: Db, userId: string, phone: string): Promise<void> {
  try {
    await db.client.send(
      new DeleteCommand({
        TableName: db.tableName,
        Key: phoneOwnerKey(phone),
        ConditionExpression: 'userId = :me',
        ExpressionAttributeValues: { ':me': userId },
      }),
    );
  } catch (error) {
    // Someone else is signed in on it now, or nobody is.
    if (!conditionFailed(error)) throw error;
  }
}

const idOf = (endpoint: string): string => createHash('sha256').update(endpoint).digest('hex');

function isPushAddress(text: string): boolean {
  if (text.length > MAX_ADDRESS || !URL.canParse(text)) return false;
  const { protocol, host } = new URL(text);
  return protocol === 'https:' && SERVICES.test(host);
}

/** Whether some text is this many bytes, in base64url. */
const holds = (text: string, bytes: number): boolean =>
  /^[\w-]+$/.test(text) && Buffer.from(text, 'base64url').length === bytes;
