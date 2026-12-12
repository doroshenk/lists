import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteAccount } from './account';
import { FakeDb } from './fake-db';
import { createInvite, listPendingInvites } from './invites';
import { addItem, listItems } from './items';
import { byUser, deletedKey, listKey, memberKey, profileKey } from './keys';
import { createList, listMine } from './lists';
import { savePushSubscription } from './push';

const LIST = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const ITEM = '00000000-0000-4000-8000-000000000003';

const deleteUser = vi.fn<() => Promise<void>>();
const wait = vi.fn<() => Promise<void>>();
let db: FakeDb;
beforeEach(() => {
  deleteUser.mockReset().mockResolvedValue();
  wait.mockReset().mockResolvedValue();
  db = new FakeDb();
  for (const id of ['ann', 'bob', 'cat'])
    db.put({ ...profileKey(id), displayName: id, listCount: 0 });
});

const create = (id = LIST, owner = 'ann') =>
  createList(db, owner, { id, name: 'Costco', icon: '🛒' });
const join = (id: string, joinedAt: number, listId = LIST) => {
  const list = db.get(listKey(listId));
  db.put(
    { ...memberKey(listId, id), ...byUser(id, listId), role: 'member', joinedAt },
    { ...list, ...listKey(listId), memberCount: Number(list?.memberCount) + 1 },
    { ...db.get(profileKey(id)), ...profileKey(id), listCount: 1 },
  );
};
const NOW = 1_800_000_000_000;
const remove = (who = 'ann') => deleteAccount(db, who, deleteUser, NOW, wait);
/** Puts them on a list where the index cannot see it yet. */
const joinUnseen = (who: string) => {
  db.put(
    { ...memberKey(LIST, who), role: 'member', joinedAt: 5 },
    { ...db.get(listKey(LIST)), ...listKey(LIST), memberCount: 2 },
    { ...db.get(profileKey(who)), ...profileKey(who), listCount: 1 },
  );
  return () => {
    db.put({ ...db.get(memberKey(LIST, who)), ...memberKey(LIST, who), ...byUser(who, LIST) });
  };
};
const people = async (as: string) =>
  (await listMine(db, as)).map(({ members }) => members.map(({ id, role }) => `${id} ${role}`));
/** Every row but those with this sort key. */
const keysBut = (sk: string) => db.keys().filter((key) => !key.endsWith(` ${sk}`));
/** The rows with anything of theirs in, keys or contents, but the note that they were deleted. */
const rowsAbout = (who: string) =>
  [...db.rows.entries()]
    .filter(([key, row]) => JSON.stringify(row).includes(who) && key !== `USER#${who} DELETED`)
    .map(([key]) => key);
const phone = (n: number) => ({
  endpoint: `https://web.push.apple.com/${String(n)}`,
  p256dh: Buffer.alloc(65).toString('base64url'),
  auth: Buffer.alloc(16).toString('base64url'),
});

describe('deleting an account', () => {
  it('removes everything about them, and lets them in no more', async () => {
    await savePushSubscription(db, 'ann', phone(1));
    await savePushSubscription(db, 'ann', phone(2));
    db.put({ pk: 'USER#ann', sk: 'UPLOADS#1', count: 1 });
    await remove();

    expect(rowsAbout('ann')).toEqual([]);
    expect(deleteUser).toHaveBeenCalledOnce();
    expect(db.get(profileKey('bob'))).toBeDefined();
  });

  it('leaves who is signed in on a phone alone once someone else is', async () => {
    await savePushSubscription(db, 'ann', phone(1));
    await savePushSubscription(db, 'bob', phone(1));
    await remove();

    expect(rowsAbout('bob')).toContain(db.keys().find((key) => key.startsWith('PHONE#')));
  });

  it('remembers for a day that they were deleted, longer than their sign-in lasts', async () => {
    await remove();

    expect(db.get(deletedKey('ann'))).toEqual({
      ...deletedKey('ann'),
      expiresAt: NOW / 1000 + 86_400,
    });
  });

  it('remembers it first, so nothing new of theirs is made meanwhile', async () => {
    deleteUser.mockRejectedValue(new Error('Cognito is down'));
    await expect(remove()).rejects.toThrow('Cognito is down');

    expect(db.get(deletedKey('ann'))).toBeDefined();
  });

  it('keeps that through being sent again', async () => {
    await remove();
    await remove();

    expect(db.get(deletedKey('ann'))).toBeDefined();
    expect(db.get(profileKey('bob'))).toBeDefined();
  });

  it('deletes lists that only they were on, with everything on them', async () => {
    await create();
    await addItem(db, 'ann', { listId: LIST, id: ITEM, name: 'Milk', at: 1 });
    await createInvite(db, 'ann', LIST);
    await remove();

    expect(keysBut('DELETED')).toEqual(['USER#bob PROFILE', 'USER#cat PROFILE']);
  });

  it('gives lists they own to whoever has been on them longest', async () => {
    await create();
    join('bob', 9);
    join('cat', 5);
    await remove();

    expect(await people('cat')).toEqual([['cat owner', 'bob member']]);
    expect(db.get(listKey(LIST))).toMatchObject({ ownerId: 'cat', memberCount: 2 });
  });

  it('takes them off lists other people own', async () => {
    await create(LIST, 'bob');
    join('ann', 5);
    await remove();

    expect(await people('bob')).toEqual([['bob owner']]);
    expect(db.get(listKey(LIST))).toMatchObject({ ownerId: 'bob', memberCount: 1 });
  });

  it('works with more lists than the table gives back at a time', async () => {
    const ids = Array.from({ length: 5 }, (_, i) => LIST.replace(/1$/, String(i)));
    for (const id of ids) await create(id);
    await remove();

    expect(keysBut('DELETED')).toEqual(['USER#bob PROFILE', 'USER#cat PROFILE']);
  });

  it('leaves what they added, by a former member', async () => {
    await create();
    join('bob', 5);
    await addItem(db, 'ann', { listId: LIST, id: ITEM, name: 'Milk', at: 1 });
    await remove();

    expect(await listItems(db, 'bob', LIST)).toMatchObject([
      { name: { value: 'Milk' }, addedByName: null },
    ]);
  });

  it('revokes the invites they sent, but nobody else’s', async () => {
    await create();
    join('bob', 5);
    await createInvite(db, 'ann', LIST);
    await createInvite(db, 'bob', LIST);
    await remove();

    expect(await listPendingInvites(db, 'bob', LIST)).toMatchObject([{ sentByName: 'bob' }]);
  });

  it('finishes deleting a list that was stopped half way', async () => {
    await create();
    await addItem(db, 'ann', { listId: LIST, id: ITEM, name: 'Milk', at: 1 });
    db.rows.delete(`LIST#${LIST} META`);
    await remove();

    expect(keysBut('DELETED')).toEqual(['USER#bob PROFILE', 'USER#cat PROFILE']);
  });

  it('takes them off a list that its owner has half deleted', async () => {
    await create(LIST, 'bob');
    join('ann', 5);
    db.rows.delete(`LIST#${LIST} META`);
    await remove();

    expect(rowsAbout('ann')).toEqual([]);
  });

  it('can be sent again if it stops half way, and keeps them able to until it is done', async () => {
    await create();
    await create(OTHER);
    join('bob', 5);
    let writes = 0;
    db.fail = (command) =>
      command.constructor.name === 'TransactWriteCommand' && (writes += 1) === 3;
    await expect(remove()).rejects.toThrow('DynamoDB is down');
    expect(deleteUser).not.toHaveBeenCalled();
    db.fail = () => false;
    await remove();

    expect(rowsAbout('ann')).toEqual([]);
    expect(await people('bob')).toEqual([['bob owner']]);
  });

  it('copes with being given a list meanwhile', async () => {
    await create(LIST, 'bob');
    join('ann', 5);
    let given = false;
    db.fail = (command) => {
      if (!given && command.constructor.name === 'TransactWriteCommand') {
        given = true;
        change('ann', 'owner');
        change('bob', 'member');
        db.put({ ...db.get(listKey(LIST)), ...listKey(LIST), ownerId: 'ann' });
      }
      return false;
    };
    const change = (who: string, role: string) => {
      db.put({ ...db.get(memberKey(LIST, who)), ...memberKey(LIST, who), role });
    };
    await remove();

    expect(rowsAbout('ann')).toEqual([]);
    expect(await people('bob')).toEqual([['bob owner']]);
  });

  it('waits for a list the index has not shown yet', async () => {
    await create(LIST, 'bob');
    const seen = joinUnseen('ann');
    wait.mockImplementation(() => {
      seen();
      return Promise.resolve();
    });
    await remove();

    expect(wait).toHaveBeenCalledOnce();
    expect(rowsAbout('ann')).toEqual([]);
    expect(await people('bob')).toEqual([['bob owner']]);
  });

  it('stops before deleting them if the index never shows it', async () => {
    await create(LIST, 'bob');
    joinUnseen('ann');

    await expect(remove()).rejects.toThrow('not shown');
    expect(wait).toHaveBeenCalledTimes(4);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('trusts the list over their place on it about who owns it', async () => {
    await create(LIST, 'bob');
    join('ann', 5);
    join('cat', 6);
    db.put({ ...db.get(memberKey(LIST, 'ann')), ...memberKey(LIST, 'ann'), role: 'owner' });
    await remove();

    expect(rowsAbout('ann')).toEqual([]);
    expect(await people('bob')).toEqual([['bob owner', 'cat member']]);
    expect(deleteUser).toHaveBeenCalledOnce();
  });

  it('stops if putting that right fails for another reason', async () => {
    await create(LIST, 'bob');
    join('ann', 5);
    db.put({ ...db.get(memberKey(LIST, 'ann')), ...memberKey(LIST, 'ann'), role: 'owner' });
    db.fail = (command) => command.constructor.name === 'TransactWriteCommand';

    await expect(remove()).rejects.toThrow('DynamoDB is down');
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('gives up if the list keeps changing under it', async () => {
    await create(LIST, 'bob');
    join('ann', 5);
    db.fail = (command) => {
      // Ann is made its owner again every time she is about to leave.
      if (command.constructor.name === 'TransactWriteCommand') {
        db.put({ ...db.get(memberKey(LIST, 'ann')), ...memberKey(LIST, 'ann'), role: 'owner' });
        db.put({ ...db.get(memberKey(LIST, 'bob')), ...memberKey(LIST, 'bob'), role: 'member' });
        db.put({ ...db.get(listKey(LIST)), ...listKey(LIST), ownerId: 'ann' });
      }
      return false;
    };

    await expect(remove()).rejects.toThrow('NOT_ALLOWED');
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
