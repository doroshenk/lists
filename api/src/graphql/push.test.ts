import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { FakeDb } from './fake-db';
import { phoneOwnerKey, pushPk } from './keys';
import { removePushSubscription, savePushSubscription, type PushSubscription } from './push';

const bytes = (length: number) => Buffer.alloc(length, 7).toString('base64url');
const phone = (n = 1): PushSubscription => ({
  endpoint: `https://web.push.apple.com/phone-${String(n)}`,
  p256dh: bytes(65),
  auth: bytes(16),
});

let db: FakeDb;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
  db = new FakeDb();
});
afterEach(() => {
  vi.useRealTimers();
});

const save = (who: string, subscription = phone()) => savePushSubscription(db, who, subscription);
const rows = () => [...db.rows.values()];
/** As DynamoDB's index can be, a moment after a write: not showing it yet. */
const indexBehind = () => {
  const send = db.client.send.bind(db.client);
  vi.spyOn(db.client, 'send').mockImplementation((command: object) =>
    command instanceof QueryCommand && command.input.IndexName
      ? Promise.resolve({ Items: [] })
      : send(command),
  );
};
const phonesOf = (who: string) =>
  rows()
    .filter(({ pk }) => pk === `USER#${who}`)
    .map(({ endpoint }) => endpoint);

describe('a phone that wants push notifications', () => {
  it('is saved, with what is needed to send them to it', async () => {
    expect(await save('ann')).toBe(true);

    expect(rows()).toEqual([
      {
        pk: expect.stringMatching(/^PHONE#[0-9a-f]{64}$/) as unknown,
        sk: 'OWNER',
        userId: 'ann',
      },
      {
        pk: 'USER#ann',
        sk: expect.stringMatching(/^PUSH#[0-9a-f]{64}$/) as unknown,
        gsi1pk: expect.stringMatching(/^PUSH#[0-9a-f]{64}$/) as unknown,
        gsi1sk: 'USER#ann',
        ...phone(),
        savedAt: Date.now(),
      },
    ]);
  });

  it('is saved once, however often it says so', async () => {
    await save('ann');
    await save('ann', { ...phone(), auth: bytes(16) });

    expect(rows()).toHaveLength(2);
  });

  it('is one of several a person may have', async () => {
    await save('ann', phone(1));
    await save('ann', phone(2));

    expect(phonesOf('ann')).toHaveLength(2);
  });

  it('takes the place of the one saved longest ago, if they have ten', async () => {
    for (let n = 1; n <= 11; n++) {
      vi.setSystemTime(1_800_000_000_000 + n);
      await save('ann', phone(n));
    }

    expect(phonesOf('ann')).toHaveLength(10);
    expect(phonesOf('ann')).not.toContain(phone(1).endpoint);
    expect(rows().filter(({ sk }) => sk === 'OWNER')).toHaveLength(10);
  });

  it('is kept over the others when they were all saved at the same moment', async () => {
    for (let n = 1; n <= 11; n++) await save('ann', phone(n));

    expect(phonesOf('ann')).toHaveLength(10);
    expect(phonesOf('ann')).toContain(phone(11).endpoint);
  });

  it('gets them only for whoever is signed in on it now', async () => {
    await save('ann');
    await save('bob');

    expect(phonesOf('ann')).toEqual([]);
    expect(phonesOf('bob')).toEqual([phone().endpoint]);
  });

  it('gets them only for whoever is signed in on it now, before the index has caught up', async () => {
    await save('ann');
    indexBehind();
    await save('bob');

    expect(phonesOf('ann')).toEqual([]);
    expect(phonesOf('bob')).toEqual([phone().endpoint]);
  });

  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://wns2-by3p.notify.windows.com/w/?token=abc',
    'https://web.push.apple.com/abc',
  ])('may use any service that sends them (%s)', async (endpoint) => {
    expect(await save('ann', { ...phone(), endpoint })).toBe(true);
  });

  it.each<[string, Partial<PushSubscription>]>([
    ['is not an address', { endpoint: 'nonsense' }],
    ['is somewhere else', { endpoint: 'https://example.com/push' }],
    ['only looks like the right place', { endpoint: 'https://notify.windows.com.example.com/' }],
    ['is not secure', { endpoint: 'http://web.push.apple.com/abc' }],
    ['names another port', { endpoint: 'https://web.push.apple.com:8443/abc' }],
    ['is too long', { endpoint: `https://web.push.apple.com/${'a'.repeat(1001)}` }],
    ['has no key', { p256dh: '' }],
    ['has a key that is not one', { p256dh: bytes(64) }],
    ['has no secret', { auth: 'not base 64!' }],
  ])('is refused if it %s', async (_, bad) => {
    await expect(save('ann', { ...phone(), ...bad })).rejects.toThrow('PUSH_INVALID');
    expect(rows()).toEqual([]);
  });
});

describe('a phone that wants no more', () => {
  const remove = (who: string, endpoint = phone().endpoint) =>
    removePushSubscription(db, who, endpoint);

  it('is forgotten', async () => {
    await save('ann', phone(1));
    await save('ann', phone(2));

    expect(await remove('ann')).toBe(true);
    expect(phonesOf('ann')).toEqual([phone(2).endpoint]);
    expect(rows().filter(({ sk }) => sk === 'OWNER')).toHaveLength(1);
  });

  it('can say so twice', async () => {
    expect(await remove('ann')).toBe(true);
  });

  it("is not forgotten because someone else's is", async () => {
    await save('ann');
    await remove('bob');

    expect(phonesOf('ann')).toHaveLength(1);
    expect(rows().filter(({ sk }) => sk === 'OWNER')).toHaveLength(1);
  });
});

it('has keys as docs/data-model.md says', () => {
  expect(pushPk('abc')).toBe('PUSH#abc');
  expect(phoneOwnerKey('abc')).toEqual({ pk: 'PHONE#abc', sk: 'OWNER' });
});
