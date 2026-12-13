import { deleteAll, keyOf, queryAll, type Db, type Row } from '../graphql/db';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { blockedKey, profileKey } from '../graphql/keys';
import { memberId, readList } from '../graphql/lists';
import { displayNames } from '../graphql/profile';
import { forgetAdds, readAdds } from './adds';
import type { PushMessage } from './messages';

/** What a phone is sent. The service worker shows it. */
export interface Push {
  title: string;
  /** The screen that tapping it opens. */
  path: string;
  /** One replaces another that has the same tag. */
  tag: string;
}

export interface Phone {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Sends a push notification, or finds out that the phone has stopped listening. */
export type PostPush = (phone: Phone, push: Push) => Promise<'sent' | 'gone'>;

/**
 * Tells the people on a list what has happened on it, except about items if they have muted it.
 * `ready` gets whatever sending needs, such as the keys, while the message can still be retried.
 */
export const makeSender =
  (db: Db, post: PostPush, ready: () => Promise<unknown> = () => Promise.resolve()) =>
  async (body: string) => {
    const message = JSON.parse(body) as PushMessage;
    const { listId } = message;
    const adds =
      message.kind === 'added' ? await readAdds(db, listId, message.at) : new Map<string, number>();
    if (!adds) return;

    const { details, members } = await readList(db, listId);
    if (!details) return;
    const on = new Set(members.map(memberId));
    if (message.kind === 'joined' && !on.has(message.userId)) return;
    // Muting a list is only about its items.
    const listening = members
      .filter(({ muted }) => message.kind === 'joined' || muted !== true)
      .map(memberId);

    const listName = String(details.name);
    const actors = message.kind === 'joined' ? [message.userId] : [...adds.keys()];
    const names = await displayNames(db, actors);
    const nameOf = (userId: string) => names.get(userId) ?? 'Someone';
    /** What to tell one person, if anything. */
    const titleFor = (userId: string): string | undefined => {
      if (message.kind === 'joined')
        return userId === message.userId
          ? undefined
          : `${nameOf(message.userId)} joined ${listName}`;
      return addedText(
        [...adds].filter(([adder]) => adder !== userId),
        nameOf,
        listName,
      );
    };

    // All of this comes first, so that if it fails it can be tried again.
    const sending: [Row, Push][] = [];
    for (const userId of listening) {
      const title = titleFor(userId);
      if (title === undefined) continue;
      const push = { title, path: `/lists/${listId}`, tag: `${message.kind}-${listId}` };
      for (const phone of await phonesOf(db, userId)) sending.push([phone, push]);
    }
    await ready();
    if (message.kind === 'added' && !(await forgetAdds(db, listId, message.at))) return;
    await Promise.all(sending.map(([phone, push]) => sendTo(db, post, phone, push)));
  };

/** Says who added how many items, if anyone did. */
function addedText(
  adds: [userId: string, count: number][],
  nameOf: (userId: string) => string,
  listName: string,
): string | undefined {
  const [first, ...others] = adds;
  if (!first) return undefined;
  const [adder, count] = first;
  if (others.length === 0)
    return `${nameOf(adder)} added ${count === 1 ? 'an item' : `${String(count)} items`} to ${listName}`;
  const total = adds.reduce((sum, [, each]) => sum + each, 0);
  return `${String(total)} items were added to ${listName}`;
}

/** Every phone someone has asked for push notifications on, or none if an admin blocked them. */
async function phonesOf(db: Db, userId: string): Promise<Row[]> {
  const { Item: blocked } = await db.client.send(
    new GetCommand({ TableName: db.tableName, Key: blockedKey(userId), ConsistentRead: true }),
  );
  if (blocked) return [];
  return queryAll(db, {
    KeyConditionExpression: 'pk = :user AND begins_with(sk, :push)',
    ExpressionAttributeValues: { ':user': profileKey(userId).pk, ':push': 'PUSH#' },
  });
}

async function sendTo(db: Db, post: PostPush, phone: Row, push: Push): Promise<void> {
  const { endpoint, p256dh, auth } = phone;
  const keys = { p256dh: String(p256dh), auth: String(auth) };
  try {
    const result = await post({ endpoint: String(endpoint), keys }, push);
    if (result === 'gone') await deleteAll(db, [keyOf(phone)]);
  } catch (error) {
    // Trying again would send it twice to the phones that got it.
    console.error('A push notification was not sent', error);
  }
}
