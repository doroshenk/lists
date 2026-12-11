import { createHash } from 'node:crypto';
import { DeleteCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { deleteAll, keyOf, queryAll, type Db } from './db';
import { UserError } from './errors';
import { byPhone, profileKey, pushKey, pushPk } from './keys';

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
  const savedBefore = await queryAll(db, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :phone',
    ExpressionAttributeValues: { ':phone': pushPk(phone) },
  });
  // Whoever was signed in on it before did not sign out.
  await deleteAll(
    db,
    savedBefore.map(keyOf).filter(({ pk }) => pk !== mine.pk),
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
  phones.sort((a, b) => Number(b.savedAt) - Number(a.savedAt));
  await deleteAll(db, phones.slice(MAX_PHONES).map(keyOf));
  return true;
}

export async function removePushSubscription(
  db: Db,
  userId: string,
  endpoint: string,
): Promise<boolean> {
  await db.client.send(
    new DeleteCommand({ TableName: db.tableName, Key: pushKey(userId, idOf(endpoint)) }),
  );
  return true;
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
