import webPush, { WebPushError } from 'web-push';
import type { Keys } from './make-keys';
import type { PostPush } from './sender';

/** Who the push services can take it up with if we misuse them. */
const CONTACT = 'https://lists.doroshenk.com';
/** How long a phone that is off or has no signal has to get one. */
const DAY_SECONDS = 24 * 60 * 60;

export const makePostPush =
  (readKeys: () => Promise<Keys>): PostPush =>
  async (phone, push) => {
    const { publicKey, privateKey } = await readKeys();
    try {
      await webPush.sendNotification(phone, JSON.stringify(push), {
        TTL: DAY_SECONDS,
        timeout: 10_000,
        vapidDetails: { subject: CONTACT, publicKey, privateKey },
      });
      return 'sent';
    } catch (error) {
      if (error instanceof WebPushError && [404, 410].includes(error.statusCode)) return 'gone';
      throw error;
    }
  };
