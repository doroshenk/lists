import type { PreAuthenticationTriggerEvent } from 'aws-lambda';
import { describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../graphql/fake-db';
import { MAX_SIGN_INS_AN_HOUR, makePreAuthentication } from './pre-authentication';

const HOUR = 3_600_000;
const event = (userName: string) =>
  ({
    triggerSource: 'PreAuthentication_Authentication',
    userName,
    request: { userAttributes: { email: `${userName}@example.com` } },
    response: {},
  }) as unknown as PreAuthenticationTriggerEvent;

describe('the pre-authentication trigger', () => {
  it('lets someone ask for 5 codes an hour, and no more', async () => {
    const db = new FakeDb();
    const now = Date.UTC(2030, 0, 1, 10, 0);
    const trigger = makePreAuthentication(db, () => now);

    const log = vi.spyOn(console, 'log').mockReturnValue();

    expect(MAX_SIGN_INS_AN_HOUR).toBe(5);
    for (let i = 0; i < 5; i += 1) await expect(trigger(event('ann'))).resolves.toBeDefined();
    expect(log).not.toHaveBeenCalled();
    await expect(trigger(event('ann'))).rejects.toThrow('TOO_MANY_CODES');
    // For the alarm when anyone reaches a limit.
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'LIMIT_REACHED {"limit":"TOO_MANY_CODES","user":"ann"}',
    );
    log.mockRestore();
  });

  it('counts each person apart', async () => {
    const db = new FakeDb();
    const trigger = makePreAuthentication(db, () => 0);
    for (let i = 0; i < 5; i += 1) await trigger(event('ann'));

    await expect(trigger(event('ben'))).resolves.toBeDefined();
  });

  it('starts again the next hour, and forgets the count a day later', async () => {
    const db = new FakeDb();
    let now = Date.UTC(2030, 0, 1, 10, 59);
    const trigger = makePreAuthentication(db, () => now);
    for (let i = 0; i < 5; i += 1) await trigger(event('ann'));

    now += 2 * 60_000;
    await expect(trigger(event('ann'))).resolves.toBeDefined();
    for (const row of db.rows.values())
      expect(row.expiresAt).toBeGreaterThanOrEqual(Math.floor((now + 23 * HOUR) / 1000));
  });

  it('notes for a year that the person signs in with codes, for the admin panel', async () => {
    const db = new FakeDb();
    const now = Date.UTC(2030, 0, 1, 10, 0);
    await makePreAuthentication(db, () => now)(event('ann'));

    expect(db.get({ pk: 'USER#ann', sk: 'CODE' })).toEqual({
      pk: 'USER#ann',
      sk: 'CODE',
      lastAt: now,
      expiresAt: Math.floor((now + 366 * 24 * HOUR) / 1000),
    });
  });

  it('notes nothing new for a code it refuses', async () => {
    const db = new FakeDb();
    let now = Date.UTC(2030, 0, 1, 10, 0);
    const trigger = makePreAuthentication(db, () => now);
    for (let i = 0; i < 5; i += 1) await trigger(event('ann'));

    now += 60_000;
    await expect(trigger(event('ann'))).rejects.toThrow('TOO_MANY_CODES');
    expect(db.get({ pk: 'USER#ann', sk: 'CODE' })?.lastAt).toBe(now - 60_000);
  });

  it('keeps no address', async () => {
    const db = new FakeDb();
    await makePreAuthentication(db, () => 0)(event('ann'));

    expect(JSON.stringify([...db.rows.values()])).not.toContain('example.com');
  });

  it('lets people in if the count cannot be kept', async () => {
    const db = new FakeDb();
    db.fail = () => true;

    await expect(makePreAuthentication(db, () => 0)(event('ann'))).resolves.toBeDefined();
  });
});
