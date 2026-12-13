import { describe, expect, it, vi } from 'vitest';
import type { Account, Directory } from './admin';
import { adminBlock, adminDelete, adminUnblock } from './admin-actions';
import { adminLog } from './admin-log';
import { FakeDb } from './fake-db';

const NOW = Date.UTC(2030, 0, 10, 12);

const account = (id: string): Account => ({
  username: `name-${id}`,
  id,
  email: `${id}@example.com`,
  createdAt: 0,
  google: false,
  enabled: true,
});

const makeDirectory = () => ({
  accounts: vi.fn<Directory['accounts']>(() => Promise.resolve([account('sam'), account('admin')])),
  signIns: vi.fn<Directory['signIns']>(() => Promise.resolve([])),
  forgetSignIns: vi.fn<Directory['forgetSignIns']>(() => Promise.resolve()),
  block: vi.fn<Directory['block']>(() => Promise.resolve()),
  unblock: vi.fn<Directory['unblock']>(() => Promise.resolve()),
});

describe('blocking someone', () => {
  it('refuses them at once, turns their account off, signs them out, and logs it', async () => {
    const db = new FakeDb();
    const directory = makeDirectory();

    expect(await adminBlock(db, directory, 'admin', 'sam', NOW)).toBe(true);

    expect(db.get({ pk: 'USER#sam', sk: 'BLOCKED' })).toMatchObject({ at: NOW });
    expect(directory.block).toHaveBeenCalledExactlyOnceWith('name-sam');
    expect(await adminLog(db, NOW)).toEqual([
      { at: NOW, action: 'Blocked', email: 'sam@example.com' },
    ]);
  });

  it('can be undone', async () => {
    const db = new FakeDb();
    const directory = makeDirectory();
    await adminBlock(db, directory, 'admin', 'sam', NOW);

    expect(await adminUnblock(db, directory, 'admin', 'sam', NOW + 1)).toBe(true);

    expect(db.get({ pk: 'USER#sam', sk: 'BLOCKED' })).toBeUndefined();
    expect(directory.unblock).toHaveBeenCalledExactlyOnceWith('name-sam');
    expect((await adminLog(db, NOW + 1)).map(({ action }) => action)).toEqual([
      'Unblocked',
      'Blocked',
    ]);
  });
});

describe('deleting someone', () => {
  it('needs their email typed, in any case, and then deletes them as they could themselves', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#sam', sk: 'PROFILE', displayName: 'Sam' });
    const directory = makeDirectory();
    const deleteUser = vi.fn(() => Promise.resolve());

    expect(
      await adminDelete(db, directory, deleteUser, 'admin', 'sam', ' Sam@Example.com ', NOW),
    ).toBe(true);

    expect(db.get({ pk: 'USER#sam', sk: 'PROFILE' })).toBeUndefined();
    expect(db.get({ pk: 'USER#sam', sk: 'DELETED' })).toBeDefined();
    expect(directory.forgetSignIns).toHaveBeenCalledExactlyOnceWith('name-sam');
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith('name-sam');
    expect(await adminLog(db, NOW)).toEqual([
      { at: NOW, action: 'Deleted', email: 'sam@example.com' },
    ]);
  });

  it('logs a deletion before it happens, as it cannot be repeated once done', async () => {
    const db = new FakeDb();
    const deleteUser = vi.fn(() => Promise.reject(new Error('Cognito is down')));

    await expect(
      adminDelete(db, makeDirectory(), deleteUser, 'admin', 'sam', 'sam@example.com', NOW),
    ).rejects.toThrow('Cognito is down');

    expect(await adminLog(db, NOW)).toEqual([
      { at: NOW, action: 'Deleted', email: 'sam@example.com' },
    ]);
  });

  it('does nothing if the email typed is not theirs', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#sam', sk: 'PROFILE', displayName: 'Sam' });
    const deleteUser = vi.fn(() => Promise.resolve());

    await expect(
      adminDelete(db, makeDirectory(), deleteUser, 'admin', 'sam', 'alex@example.com', NOW),
    ).rejects.toThrow('EMAIL_MISMATCH');
    expect(db.keys()).toEqual(['USER#sam PROFILE']);
    expect(deleteUser).not.toHaveBeenCalled();
  });
});

describe('every admin action', () => {
  // docs/plan.md has one admin, John, and people are added to the group only by hand, so the
  // only account an action is refused on is the admin's own.

  const actions = {
    block: (db: FakeDb, directory: Directory, adminId: string, userId: string) =>
      adminBlock(db, directory, adminId, userId, NOW),
    unblock: (db: FakeDb, directory: Directory, adminId: string, userId: string) =>
      adminUnblock(db, directory, adminId, userId, NOW),
    delete: (db: FakeDb, directory: Directory, adminId: string, userId: string) =>
      adminDelete(db, directory, vi.fn(), adminId, userId, `${userId}@example.com`, NOW),
  };

  it.each(Object.entries(actions))('refuses to %s the admin themselves', async (_, act) => {
    const db = new FakeDb();

    await expect(act(db, makeDirectory(), 'admin', 'admin')).rejects.toThrow('NOT_YOURSELF');
    expect(db.keys()).toEqual([]);
  });

  it.each(Object.entries(actions))('refuses to %s someone with no account', async (_, act) => {
    const db = new FakeDb();

    await expect(act(db, makeDirectory(), 'admin', 'nobody')).rejects.toThrow('PERSON_NOT_FOUND');
    expect(db.keys()).toEqual([]);
  });
});
