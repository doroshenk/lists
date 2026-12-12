import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError, type ErrorReport } from './client-errors';
import { FakeDb } from './fake-db';

afterEach(() => {
  vi.restoreAllMocks();
});

const HOUR = 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
const report = { name: 'TypeError', where: '/lists/:id', stack: 'a@/assets/index-x.js:1:2' };

let db: FakeDb;
let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  db = new FakeDb();
  log = vi.spyOn(console, 'log').mockReturnValue();
});
const send = (sent: Partial<ErrorReport> = {}, who = 'ann', now = NOW) =>
  reportError(db, who, { ...report, ...sent }, now);

describe('reportError', () => {
  it('logs it where an alarm counts it, without saying who sent it', async () => {
    expect(await send()).toBe(true);
    expect(log).toHaveBeenCalledExactlyOnceWith(`CLIENT_ERROR ${JSON.stringify(report)}`);
  });

  it.each([
    { name: 'Error' },
    { name: 'NotAnError', stack: '' },
    { name: 'AbortError', where: '/' },
    { where: '/lists/:id/items/:id' },
    { stack: '<anonymous>@/assets/a-1.js:1:2\n@/assets/b.js:30:4\nf.g$@/sw.js:5:6\n@/:7:8' },
  ])('takes what the app sends (%#)', async (sent) => {
    await send(sent);

    expect(log).toHaveBeenCalledOnce();
  });

  it.each([
    { name: 'a'.repeat(101) },
    { name: 'Error\nCLIENT_ERROR {}' },
    // A level word, which could make the log look as if the resolver failed.
    { name: 'ERROR' },
    { name: 'Milk' },
    // Someone's own words, or an id, where the app puts only its own words.
    { where: '/lists/Alex Smith' },
    { where: '/lists/0a1b2c' },
    { where: 'w'.repeat(201) },
    { where: '' },
    { stack: 'Milk and eggs' },
    { stack: 'a@https://example.com/x.js:1:2' },
    { stack: 'a@/assets/x.js:1:2 ERROR' },
    { stack: Array.from({ length: 11 }, () => 'a@/assets/x.js:1:2').join('\n') },
    { stack: `${'a'.repeat(100)}@/${'b'.repeat(2000)}.js:1:2` },
  ])('refuses one that cannot be from the app (%#)', async (sent) => {
    await expect(send(sent)).rejects.toThrow('REPORT_INVALID');
    expect(log).not.toHaveBeenCalled();
  });

  it('logs only a few an hour from each person, so nobody can set the alarm off alone', async () => {
    for (let i = 0; i < 6; i += 1) expect(await send()).toBe(true);
    expect(log).toHaveBeenCalledTimes(5);

    await send({}, 'bob');
    await send({}, 'ann', NOW + HOUR);
    expect(log).toHaveBeenCalledTimes(7);
  });

  it('does not count ones it refuses', async () => {
    await expect(send({ name: 'Milk' })).rejects.toThrow('REPORT_INVALID');

    expect(db.keys()).toEqual([]);
  });

  it('keeps the count a day after its hour, for the admin panel to add up', async () => {
    await send();

    expect(db.rows.values().next().value).toMatchObject({
      expiresAt: (Math.floor(NOW / HOUR) + 25) * 3600,
    });
  });
});
