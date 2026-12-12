import { describe, expect, it } from 'vitest';
import { adminLog, noteAdminAction } from './admin-log';
import { FakeDb } from './fake-db';

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2030, 0, 10, 12);

describe('the admin log', () => {
  it('keeps each entry for 90 days', async () => {
    const db = new FakeDb();

    await noteAdminAction(db, 'Viewed photos', 'sam@example.com', NOW);

    const [row] = [...db.rows.values()];
    expect(row).toMatchObject({
      pk: 'ADMINLOG',
      action: 'Viewed photos',
      email: 'sam@example.com',
      at: NOW,
      expiresAt: Math.floor((NOW + 90 * DAY) / 1000),
    });
  });

  it('lists entries newest first, two in the same moment included', async () => {
    const db = new FakeDb();
    await noteAdminAction(db, 'Viewed photos', 'a@example.com', NOW - DAY);
    await noteAdminAction(db, 'Viewed photos', 'b@example.com', NOW);
    await noteAdminAction(db, 'Viewed photos', 'c@example.com', NOW);

    const log = await adminLog(db, NOW);

    expect(log.map(({ email }) => email).slice(2)).toEqual(['a@example.com']);
    expect(
      log
        .map(({ email }) => email)
        .slice(0, 2)
        .sort(),
    ).toEqual(['b@example.com', 'c@example.com']);
  });

  it('leaves out entries past their time', async () => {
    const db = new FakeDb();
    await noteAdminAction(db, 'Viewed photos', 'old@example.com', NOW - 91 * DAY);

    expect(await adminLog(db, NOW)).toEqual([]);
  });
});
