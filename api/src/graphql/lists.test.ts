import { DeleteCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeDb } from './fake-db';
import { byUser, inviteKey, itemKey, listInvites, listKey, memberKey, profileKey } from './keys';
import {
  createList,
  deleteList,
  listMine,
  renameList,
  setListIcon,
  setListMuted,
  setListTheme,
} from './lists';

const ID = '00000000-0000-4000-8000-000000000001';
const OTHER_ID = '00000000-0000-4000-8000-000000000002';

let db: FakeDb;
beforeEach(() => {
  db = new FakeDb();
  for (const [id, displayName] of [
    ['ann', 'Ann'],
    ['bob', 'Bob'],
    ['cat', 'Cat'],
  ] as const)
    db.put({ ...profileKey(id), displayName });
});

const create = (id = ID, name = 'Costco') => createList(db, 'ann', { id, name, icon: '🛒' });
/** Puts someone on a list, as accepting an invite will. */
const join = (userId: string, id = ID) => {
  db.put({ ...memberKey(id, userId), ...byUser(userId, id), role: 'member', joinedAt: 5 });
  const profile = db.get(profileKey(userId));
  db.put({ ...profileKey(userId), ...profile, listCount: Number(profile?.listCount ?? 0) + 1 });
};

describe('createList', () => {
  it('makes a list its maker owns', async () => {
    expect(await create()).toEqual({
      id: ID,
      name: 'Costco',
      icon: '🛒',
      theme: null,
      role: 'owner',
      activeCount: 0,
      starredCount: 0,
      muted: false,
      members: [
        { id: 'ann', displayName: 'Ann', role: 'owner', joinedAt: expect.any(Number) as unknown },
      ],
    });
    expect(db.get(listKey(ID))).toMatchObject({ ownerId: 'ann', memberCount: 1 });
    expect(db.get(profileKey('ann'))).toMatchObject({ displayName: 'Ann', listCount: 1 });
  });

  it('can have a theme', async () => {
    expect(
      await createList(db, 'ann', { id: ID, name: 'Costco', icon: '🛒', theme: 'teal' }),
    ).toMatchObject({ theme: 'teal' });
    expect(db.get(listKey(ID))).toMatchObject({ theme: 'teal' });
  });

  it('tidies the name', async () => {
    expect(await create(ID, '  Costco ')).toMatchObject({ name: 'Costco' });
  });

  it.each([
    [{ name: ' ' }, 'LIST_NAME_REQUIRED'],
    [{ name: 'a'.repeat(51) }, 'LIST_NAME_TOO_LONG'],
    [{ icon: 'x' }, 'LIST_ICON_INVALID'],
    [{ theme: 'grey' }, 'LIST_THEME_INVALID'],
    [{ id: 'abc' }, 'LIST_ID_INVALID'],
    [{ id: 'a#b' }, 'LIST_ID_INVALID'],
  ])('refuses %j', async (bad, code) => {
    const before = db.keys();

    await expect(
      createList(db, 'ann', { id: ID, name: 'Costco', icon: '🛒', ...bad }),
    ).rejects.toThrow(code);
    expect(db.keys()).toEqual(before);
  });

  it('allows 50 lists, and no more', async () => {
    db.put({ ...profileKey('ann'), displayName: 'Ann', listCount: 49 });
    await create();

    await expect(create(OTHER_ID)).rejects.toThrow('TOO_MANY_LISTS');
    expect(db.get(listKey(OTHER_ID))).toBeUndefined();
    expect(db.get(memberKey(OTHER_ID, 'ann'))).toBeUndefined();
  });

  it('can be sent twice, by a phone that did not hear the first one arrive', async () => {
    await create();

    expect(await create()).toMatchObject({ id: ID, name: 'Costco' });
    expect(db.get(profileKey('ann'))).toMatchObject({ listCount: 1 });
  });

  it('can be sent twice even at the limit', async () => {
    db.put({ ...profileKey('ann'), displayName: 'Ann', listCount: 49 });
    await create();

    expect(await create()).toMatchObject({ id: ID });
  });

  it("does not give away or change someone else's list with that id", async () => {
    await create();

    await expect(createList(db, 'bob', { id: ID, name: 'Mine', icon: '🔨' })).rejects.toThrow(
      'LIST_ID_INVALID',
    );
    expect(db.get(listKey(ID))).toMatchObject({ name: 'Costco', ownerId: 'ann' });
    expect(db.get(memberKey(ID, 'bob'))).toBeUndefined();
  });

  it('works for someone with no profile yet', async () => {
    expect(await createList(db, 'new', { id: ID, name: 'Costco', icon: '🛒' })).toMatchObject({
      members: [{ id: 'new', displayName: null, role: 'owner' }],
    });
  });
});

describe('listMine', () => {
  it('is empty at first', async () => {
    expect(await listMine(db, 'ann')).toEqual([]);
  });

  it('has every list someone is on, with its members, and no others', async () => {
    await create();
    await createList(db, 'bob', { id: OTHER_ID, name: "Bob's", icon: '🔨' });
    for (const id of ['bob', 'cat']) join(id);

    expect(await listMine(db, 'ann')).toEqual([
      expect.objectContaining({
        name: 'Costco',
        role: 'owner',
        members: [
          { id: 'ann', displayName: 'Ann', role: 'owner', joinedAt: expect.any(Number) as unknown },
          { id: 'bob', displayName: 'Bob', role: 'member', joinedAt: 5 },
          { id: 'cat', displayName: 'Cat', role: 'member', joinedAt: 5 },
        ],
      }),
    ]);
    const bobs = await listMine(db, 'bob');
    expect(bobs.map(({ name, role }) => [name, role]).sort()).toEqual([
      ["Bob's", 'owner'],
      ['Costco', 'member'],
    ]);
  });

  it('reads every page, for someone with many lists and members', async () => {
    const ids = Array.from(
      { length: 8 },
      (_, i) => `00000000-0000-4000-8000-00000000001${String(i)}`,
    );
    for (const id of ids) await create(id);
    for (let i = 0; i < 7; i++) {
      db.put({ ...profileKey(`m${String(i)}`), displayName: `M${String(i)}` });
      join(`m${String(i)}`, ids[0]);
    }

    const lists = await listMine(db, 'ann');
    expect(lists).toHaveLength(8);
    const members = lists.find(({ id }) => id === ids[0])?.members ?? [];
    expect(members).toHaveLength(8);
    expect(members.every(({ displayName }) => displayName !== null)).toBe(true);
  });

  it('leaves out a list that is being deleted', async () => {
    await create();
    join('bob');
    db.rows.delete(`LIST#${ID} META`);

    expect(await listMine(db, 'bob')).toEqual([]);
  });

  it('leaves out a list they were just removed from, which the index may still have', async () => {
    await create();
    join('bob');
    db.put({ pk: 'stale', sk: 'stale', ...byUser('cat', ID) });

    expect(await listMine(db, 'cat')).toEqual([]);
  });

  it('is in the order they joined', async () => {
    await create(OTHER_ID, 'Second');
    db.put({ ...db.get(memberKey(OTHER_ID, 'ann')), joinedAt: 2 });
    await create(ID, 'First');
    db.put({ ...db.get(memberKey(ID, 'ann')), joinedAt: 1 });

    expect((await listMine(db, 'ann')).map(({ name }) => name)).toEqual(['First', 'Second']);
  });
});

describe.each([
  ['renameList', () => renameList(db, 'bob', ID, 'Groceries'), { name: 'Groceries' }],
  ['setListIcon', () => setListIcon(db, 'bob', ID, '🔨'), { icon: '🔨' }],
  ['setListTheme', () => setListTheme(db, 'bob', ID, 'green'), { theme: 'green' }],
] as const)('%s', (_, change, changed) => {
  it('works for any member', async () => {
    await create();
    join('bob');

    expect(await change()).toMatchObject({ id: ID, role: 'member', ...changed });
    expect(db.get(listKey(ID))).toMatchObject({ ownerId: 'ann', memberCount: 1, ...changed });
  });

  it('does not tell anyone else the list exists', async () => {
    await create();

    await expect(change()).rejects.toThrow('LIST_NOT_FOUND');
    expect(db.get(listKey(ID))).toMatchObject({ name: 'Costco', icon: '🛒' });
  });

  it('does not bring back a list that is being deleted', async () => {
    await create();
    join('bob');
    db.rows.delete(`LIST#${ID} META`);

    await expect(change()).rejects.toThrow('LIST_NOT_FOUND');
    expect(db.get(listKey(ID))).toBeUndefined();
  });
});

describe('setListTheme', () => {
  it('takes the theme off with null', async () => {
    await createList(db, 'ann', { id: ID, name: 'Costco', icon: '🛒', theme: 'teal' });

    expect(await setListTheme(db, 'ann', ID, null)).toMatchObject({ theme: null });
    expect(await listMine(db, 'ann')).toMatchObject([{ theme: null }]);
  });
});

describe('setListMuted', () => {
  it('is only for whoever asks', async () => {
    await create();
    join('bob');

    expect(await setListMuted(db, 'bob', ID, true)).toMatchObject({ id: ID, muted: true });
    expect(await listMine(db, 'ann')).toMatchObject([{ muted: false }]);
    expect(await setListMuted(db, 'bob', ID, false)).toMatchObject({ muted: false });
    expect(db.get(memberKey(ID, 'bob'))).toMatchObject({ role: 'member' });
  });

  it('does not tell anyone else the list exists', async () => {
    await create();

    await expect(setListMuted(db, 'bob', ID, true)).rejects.toThrow('LIST_NOT_FOUND');
    expect(db.get(memberKey(ID, 'bob'))).toBeUndefined();
  });

  it('does not bring back someone who is being taken off the list', async () => {
    await create();
    join('bob');
    db.fail = (command) => {
      if (command.constructor.name === 'UpdateCommand') db.rows.delete(`LIST#${ID} MEMBER#bob`);
      return false;
    };

    await expect(setListMuted(db, 'bob', ID, true)).rejects.toThrow('LIST_NOT_FOUND');
    expect(db.get(memberKey(ID, 'bob'))).toBeUndefined();
  });

  it('fails if the database does', async () => {
    await create();
    db.fail = (command) => command.constructor.name === 'UpdateCommand';

    await expect(setListMuted(db, 'ann', ID, true)).rejects.toThrow('DynamoDB is down');
  });
});

describe('changing a list', () => {
  it.each([
    [() => renameList(db, 'ann', ID, ''), 'LIST_NAME_REQUIRED'],
    [() => renameList(db, 'ann', ID, 'a'.repeat(51)), 'LIST_NAME_TOO_LONG'],
    [() => setListIcon(db, 'ann', ID, 'x'), 'LIST_ICON_INVALID'],
    [() => setListTheme(db, 'ann', ID, 'Red'), 'LIST_THEME_INVALID'],
    [() => renameList(db, 'ann', 'a#b', 'Groceries'), 'LIST_NOT_FOUND'],
  ])('refuses what breaks the rules (%#)', async (change, code) => {
    await create();

    await expect(change()).rejects.toThrow(code);
    expect(db.get(listKey(ID))).toMatchObject({ name: 'Costco', icon: '🛒' });
  });

  it('fails if the database does, rather than saying the list is missing', async () => {
    await create();
    db.fail = (command) => !(command instanceof TransactWriteCommand);

    await expect(renameList(db, 'ann', ID, 'x')).rejects.toThrow('DynamoDB is down');
  });
});

describe('deleteList', () => {
  const fill = async () => {
    await create();
    await create(OTHER_ID, 'Kept');
    join('bob');
    join('cat');
    for (let i = 0; i < 60; i++) db.put({ ...itemKey(ID, `i${String(i)}`) });
    db.put(
      { ...itemKey(OTHER_ID, 'kept') },
      { ...inviteKey('h1'), ...listInvites(ID, 'h1') },
      { ...inviteKey('h2'), ...listInvites(OTHER_ID, 'h2') },
    );
  };
  const left = () => db.keys().filter((key) => key.includes(ID) || key.includes('h1'));
  const counts = () => ['ann', 'bob', 'cat'].map((id) => db.get(profileKey(id))?.listCount);

  it('removes the list, its members, items and invites, and nothing else', async () => {
    await fill();

    expect(await deleteList(db, 'ann', ID)).toBe(ID);
    expect(left()).toEqual([]);
    expect(db.get(listKey(OTHER_ID))).toBeDefined();
    expect(db.get(itemKey(OTHER_ID, 'kept'))).toBeDefined();
    expect(db.get(inviteKey('h2'))).toBeDefined();
  });

  it("gives everyone's place back towards their 50 lists", async () => {
    await fill();
    expect(counts()).toEqual([2, 1, 1]);
    await deleteList(db, 'ann', ID);

    expect(counts()).toEqual([1, 0, 0]);
  });

  it('is only for the owner', async () => {
    await fill();
    const before = db.keys();

    await expect(deleteList(db, 'bob', ID)).rejects.toThrow('NOT_ALLOWED');
    await expect(deleteList(db, 'dan', ID)).rejects.toThrow('LIST_NOT_FOUND');
    await expect(deleteList(db, 'ann', 'a#b')).rejects.toThrow('LIST_NOT_FOUND');
    expect(db.keys()).toEqual(before);
  });

  it('can be finished by trying again, wherever it stopped', async () => {
    // Stops after the first, second, third... write, until one goes all the way through.
    for (let allowed = 0; ; allowed++) {
      db = new FakeDb();
      for (const id of ['ann', 'bob', 'cat']) db.put({ ...profileKey(id), displayName: id });
      await fill();
      let writes = 0;
      db.fail = (command) => !/Get|Query/.test(command.constructor.name) && writes++ >= allowed;
      const stopped = await deleteList(db, 'ann', ID).then(
        () => false,
        () => true,
      );
      if (!stopped) break;
      db.fail = () => false;

      // Whatever was left, nobody sees the list once deleting has begun.
      if (allowed > 0) expect(await listMine(db, 'bob')).toEqual([]);
      await deleteList(db, 'ann', ID);
      expect(left(), `stopped after ${String(allowed)} writes`).toEqual([]);
      expect(counts()).toEqual([1, 0, 0]);
    }
  });

  it('copes with a member whose account has gone', async () => {
    await fill();
    db.rows.delete('USER#bob PROFILE');
    await deleteList(db, 'ann', ID);

    expect(left()).toEqual([]);
    expect(db.get(profileKey('bob'))).toBeUndefined();
  });

  it('will not delete a list that was handed over a moment ago', async () => {
    await fill();
    db.put({ ...db.get(listKey(ID)), ownerId: 'bob' });

    await expect(deleteList(db, 'ann', ID)).rejects.toThrow('NOT_ALLOWED');
    expect(db.get(listKey(ID))).toBeDefined();
  });

  it('fails if the database does', async () => {
    await fill();
    db.fail = (command) => command instanceof DeleteCommand;

    await expect(deleteList(db, 'ann', ID)).rejects.toThrow('DynamoDB is down');
  });
});
