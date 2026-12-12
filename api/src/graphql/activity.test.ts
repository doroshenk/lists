import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeNoteActive } from './activity';
import { FakeDb } from './fake-db';

const HOUR = 3_600_000;
const NOW = Date.UTC(2030, 0, 10, 12);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('noting who is active', () => {
  it('notes when someone was last active, kept for a year', async () => {
    const db = new FakeDb();

    await makeNoteActive(() => NOW)(db, 'u1');

    expect(db.get({ pk: 'USER#u1', sk: 'ACTIVE' })).toEqual({
      pk: 'USER#u1',
      sk: 'ACTIVE',
      at: NOW,
      expiresAt: Math.floor((NOW + 366 * 24 * HOUR) / 1000),
    });
  });

  it('writes at most once an hour for each person', async () => {
    const db = new FakeDb();
    let now = NOW;
    const note = makeNoteActive(() => now);
    const send = vi.spyOn(db.client, 'send');

    await note(db, 'u1');
    now += HOUR - 1;
    await note(db, 'u1');
    await note(db, 'u2');
    now += 1;
    await note(db, 'u1');

    expect(send).toHaveBeenCalledTimes(3);
    expect(db.get({ pk: 'USER#u1', sk: 'ACTIVE' })?.at).toBe(NOW + HOUR);
  });

  it('leaves a note another copy of the function made within the hour', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#u1', sk: 'ACTIVE', at: NOW - 60_000 });

    await makeNoteActive(() => NOW)(db, 'u1');

    expect(db.get({ pk: 'USER#u1', sk: 'ACTIVE' })?.at).toBe(NOW - 60_000);
  });

  it('notes nothing for an account that is being deleted, or was', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#u1', sk: 'DELETED' });
    const log = vi.spyOn(console, 'error');

    await makeNoteActive(() => NOW)(db, 'u1');

    expect(db.get({ pk: 'USER#u1', sk: 'ACTIVE' })).toBeUndefined();
    expect(log).not.toHaveBeenCalled();
  });

  it('never fails a request, and logs what went wrong', async () => {
    const db = new FakeDb();
    const failure = new Error('throttled');
    vi.spyOn(db.client, 'send').mockRejectedValue(failure);
    const log = vi.spyOn(console, 'error').mockReturnValue();

    await makeNoteActive(() => NOW)(db, 'u1');

    expect(log).toHaveBeenCalledWith('Could not note activity', failure);
  });

  it('tries again on the next request after a write that failed', async () => {
    const db = new FakeDb();
    let now = NOW;
    const note = makeNoteActive(() => now);
    vi.spyOn(db.client, 'send').mockRejectedValueOnce(new Error('throttled'));
    vi.spyOn(console, 'error').mockReturnValue();

    await note(db, 'u1');
    now += 60_000;
    await note(db, 'u1');

    expect(db.get({ pk: 'USER#u1', sk: 'ACTIVE' })?.at).toBe(NOW + 60_000);
  });
});
