import { describe, expect, it } from 'vitest';
import { adminPeople, type Account, type Directory } from './admin';
import { FakeDb } from './fake-db';

const HOUR = 3_600_000;
const NOW = Date.UTC(2030, 0, 10, 12, 30);
const hour = Math.floor(NOW / HOUR);
const later = Math.floor(NOW / 1000) + 3600;
const gone = Math.floor(NOW / 1000) - 1;

const sam: Account = {
  username: 'name-sam',
  id: 'sam',
  email: 'sam@example.com',
  createdAt: Date.UTC(2030, 0, 1),
  google: false,
  enabled: true,
};
const alex: Account = {
  username: 'name-alex',
  id: 'alex',
  email: 'alex@example.com',
  createdAt: Date.UTC(2030, 0, 5),
  google: true,
  enabled: true,
};

const directory = (accounts: Account[], signIns: Record<string, unknown>[] = []): Directory => ({
  accounts: () => Promise.resolve(accounts),
  signIns: () => Promise.resolve(signIns),
  forgetSignIns: () => Promise.resolve(),
  block: () => Promise.resolve(),
  unblock: () => Promise.resolve(),
});

const item = (list: string, id: string, by: string, more: object = {}) => ({
  pk: `LIST#${list}`,
  sk: `ITEM#${id}`,
  created: { at: 1, by },
  deleted: false,
  fields: {},
  ...more,
});

describe('adminPeople', () => {
  it('describes everyone with an account, newest first, with nothing on their lists', async () => {
    const db = new FakeDb();
    db.put(
      { pk: 'USER#sam', sk: 'PROFILE', displayName: 'Sam', listCount: 2 },
      { pk: 'USER#sam', sk: 'ACTIVE', at: NOW - HOUR, expiresAt: later },
      { pk: 'LIST#l1', sk: 'META', name: 'Secret plans', ownerId: 'sam' },
      { pk: 'LIST#l1', sk: 'MEMBER#sam', role: 'owner' },
      { pk: 'LIST#l1', sk: 'MEMBER#alex', role: 'member' },
      { pk: 'LIST#l2', sk: 'META', name: 'Costco', ownerId: 'alex' },
      { pk: 'LIST#l2', sk: 'MEMBER#alex', role: 'owner' },
      { pk: 'LIST#l2', sk: 'MEMBER#sam', role: 'member' },
      item('l1', 'i1', 'sam'),
      item('l1', 'i2', 'sam'),
      // Checked off, deleted, or gone: none of these is active.
      item('l1', 'i3', 'sam', {
        fields: { checked: { value: true, stamp: { at: 2, by: 'sam' } } },
      }),
      item('l1', 'i4', 'sam', { deleted: true }),
      item('l2', 'i5', 'sam', { expiresAt: gone }),
      // Unchecked again counts.
      item('l2', 'i6', 'alex', {
        fields: { checked: { value: false, stamp: { at: 3, by: 'alex' } } },
      }),
      { pk: 'INVITE#h1', sk: 'INVITE', sentBy: 'sam', expiresAt: later },
      { pk: 'INVITE#h2', sk: 'INVITE', sentBy: 'sam', expiresAt: gone },
      { pk: 'USER#sam', sk: `UPLOADS#${String(hour)}`, count: 3, expiresAt: later },
      { pk: 'USER#sam', sk: `UPLOADS#${String(hour - 1)}`, count: 9, expiresAt: later },
      { pk: 'USER#sam', sk: `REPORTS#${String(hour)}`, count: 1, expiresAt: later },
      { pk: 'USER#sam', sk: `REPORTS#${String(hour - 23)}`, count: 1, expiresAt: later },
      { pk: 'USER#sam', sk: `REPORTS#${String(hour - 24)}`, count: 5, expiresAt: later },
    );
    const signIns = [
      { pk: 'USER#name-sam', sk: `HOUR#${String(hour)}`, count: 2, expiresAt: later },
      { pk: 'USER#name-sam', sk: `HOUR#${String(hour - 1)}`, count: 4, expiresAt: later },
      { pk: 'USER#name-alex', sk: 'CODE', expiresAt: later },
    ];

    const people = await adminPeople(db, directory([sam, alex], signIns), NOW, 'someone-else');

    expect(people).toEqual([
      {
        id: 'alex',
        email: 'alex@example.com',
        displayName: null,
        signedUpAt: alex.createdAt,
        signIn: 'both',
        lastActiveAt: null,
        listsOwned: 1,
        listsJoined: 1,
        activeItems: 1,
        invitesSent: 0,
        photosThisHour: 0,
        codesThisHour: 0,
        errorReportsToday: 0,
        blocked: false,
        you: false,
        flags: [],
      },
      {
        id: 'sam',
        email: 'sam@example.com',
        displayName: 'Sam',
        signedUpAt: sam.createdAt,
        signIn: 'code',
        lastActiveAt: NOW - HOUR,
        listsOwned: 1,
        listsJoined: 1,
        activeItems: 2,
        invitesSent: 1,
        photosThisHour: 3,
        codesThisHour: 2,
        errorReportsToday: 2,
        blocked: false,
        you: false,
        flags: [],
      },
    ]);
    expect(JSON.stringify(people)).not.toMatch(/Secret plans|Costco/);
  });

  it('says Google for someone who has never asked for a code', async () => {
    const [person] = await adminPeople(new FakeDb(), directory([alex]), NOW);

    expect(person?.signIn).toBe('google');
  });

  it('forgets a code sign-in mark that has expired', async () => {
    const marks = [{ pk: 'USER#name-alex', sk: 'CODE', expiresAt: gone }];

    const [person] = await adminPeople(new FakeDb(), directory([alex], marks), NOW);

    expect(person?.signIn).toBe('google');
  });

  it('flags anyone near a limit, and puts them first', async () => {
    const db = new FakeDb();
    db.put(
      { pk: 'USER#sam', sk: 'PROFILE', displayName: 'Sam', listCount: 40 },
      { pk: 'LIST#big', sk: 'META', ownerId: 'sam', activeCount: 400, memberCount: 16 },
      { pk: 'LIST#bigger', sk: 'META', ownerId: 'sam', activeCount: 450, memberCount: 2 },
      { pk: 'USER#sam', sk: `UPLOADS#${String(hour)}`, count: 24, expiresAt: later },
      { pk: 'USER#alex', sk: 'PROFILE', displayName: 'Alex', listCount: 39 },
      { pk: 'LIST#fine', sk: 'META', ownerId: 'alex', activeCount: 399, memberCount: 15 },
      { pk: 'USER#alex', sk: `UPLOADS#${String(hour)}`, count: 23, expiresAt: later },
      { pk: 'USER#alex', sk: `REPORTS#${String(hour)}`, count: 2, expiresAt: later },
    );
    const signIns = [
      { pk: 'USER#name-sam', sk: `HOUR#${String(hour)}`, count: 5, expiresAt: later },
      { pk: 'USER#name-alex', sk: `HOUR#${String(hour)}`, count: 4, expiresAt: later },
    ];

    const people = await adminPeople(db, directory([sam, alex], signIns), NOW);

    expect(people.map(({ id, flags }) => ({ id, flags }))).toEqual([
      {
        id: 'sam',
        flags: [
          'Near the list limit (40 of 50)',
          'A list of theirs is near the item limit (450 of 500)',
          'A list of theirs is near the member limit (16 of 20)',
          'Near the photo limit (24 of 30 this hour)',
          'At the sign-in code limit (5 this hour)',
        ],
      },
      { id: 'alex', flags: [] },
    ]);
  });

  it('says who is blocked, by the server or in Cognito, and puts them first', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#sam', sk: 'BLOCKED', at: NOW });
    const newest = { ...alex, id: 'newest', username: 'name-newest', createdAt: NOW };
    const off = { ...alex, id: 'off', username: 'name-off', enabled: false };

    const people = await adminPeople(db, directory([sam, newest, off]), NOW);

    expect(people.map(({ id, blocked }) => ({ id, blocked }))).toEqual([
      { id: 'off', blocked: true },
      { id: 'sam', blocked: true },
      { id: 'newest', blocked: false },
    ]);
  });

  it('says which person is the admin asking', async () => {
    const people = await adminPeople(new FakeDb(), directory([sam, alex]), NOW, 'sam');

    expect(people.map(({ id, you }) => ({ id, you }))).toEqual([
      { id: 'alex', you: false },
      { id: 'sam', you: true },
    ]);
  });

  it('is empty when nobody has an account', async () => {
    expect(await adminPeople(new FakeDb(), directory([]), NOW)).toEqual([]);
  });
});
