import webPush, { WebPushError } from 'web-push';
import { describe, expect, it, vi } from 'vitest';
import { makePostPush } from './web-push';

const { publicKey, privateKey } = webPush.generateVAPIDKeys();
const post = makePostPush(() => Promise.resolve({ publicKey, privateKey }));
const send = vi.spyOn(webPush, 'sendNotification');
const PHONE = { endpoint: 'https://web.push.apple.com/1', keys: { p256dh: 'k', auth: 'a' } };
const PUSH = { title: 'Cat joined Costco', path: '/lists/1', tag: 'joined' };
const refuse = (status: number) => new WebPushError('no', status, {}, '', PHONE.endpoint);

describe('sending a push notification', () => {
  it('signs it, and gives a phone that is off a day to get it', async () => {
    send.mockResolvedValueOnce({ statusCode: 201, body: '', headers: {} });

    expect(await post(PHONE, PUSH)).toBe('sent');
    expect(send).toHaveBeenCalledWith(PHONE, JSON.stringify(PUSH), {
      TTL: 86_400,
      timeout: 10_000,
      vapidDetails: { subject: 'https://lists.doroshenk.com', publicKey, privateKey },
    });
  });

  it.each([404, 410])('finds out that a phone has stopped listening (%i)', async (status) => {
    send.mockRejectedValueOnce(refuse(status));

    expect(await post(PHONE, PUSH)).toBe('gone');
  });

  it.each([429, 500])('fails if it is refused some other way (%i)', async (status) => {
    send.mockRejectedValueOnce(refuse(status));

    await expect(post(PHONE, PUSH)).rejects.toThrow('no');
  });
});
