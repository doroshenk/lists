import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeDb } from './fake-db';
import { createInvite, listPendingInvites } from './invites';
import { addItem, listItems } from './items';
import { byUser, listKey, memberKey, profileKey } from './keys';
import { createList, deleteList, listMine } from './lists';
import { leaveList, removeMember, transferOwnership } from './members';

const LIST = '00000000-0000-4000-8000-000000000001';

let db: FakeDb;
/** Ann owns the list; Bob and Cat are on it; Dan is not. */
beforeEach(async () => {
  db = new FakeDb();
  for (const [id, displayName] of [
    ['ann', 'Ann'],
    ['bob', 'Bob'],
    ['cat', 'Cat'],
    ['dan', 'Dan'],
  ] as const)
    db.put({ ...profileKey(id), displayName });
  await createList(db, 'ann', { id: LIST, name: 'Costco', icon: '🛒' });
  for (const id of ['bob', 'cat']) {
    db.put({ ...memberKey(LIST, id), ...byUser(id, LIST), role: 'member', joinedAt: 5 });
    db.put({ ...db.get(profileKey(id)), ...profileKey(id), listCount: 1 });
  }
  db.put({ ...db.get(listKey(LIST)), ...listKey(LIST), memberCount: 3 });
});

const remove = (memberId = 'bob', user = 'ann') =>
  removeMember(db, user, { listId: LIST, memberId });
const leave = (user = 'bob') => leaveList(db, user, LIST);
const transfer = (memberId = 'bob', user = 'ann') =>
  transferOwnership(db, user, { listId: LIST, memberId });
const people = async () => {
  const [list] = await listMine(db, 'ann');
  return list?.members.map(({ id, role }) => `${id} ${role}`);
};
const memberCount = () => db.get(listKey(LIST))?.memberCount;
const listCount = (id: string) => db.get(profileKey(id))?.listCount;
/** Does this the moment anything is written. */
const meanwhile = (change: () => void) => {
  db.fail = (command) => {
    if (command instanceof TransactWriteCommand) change();
    return false;
  };
};

describe('removeMember', () => {
  it('takes them off the list, and gives back both places it took up', async () => {
    expect(await remove()).toBe('bob');
    expect(await people()).toEqual(['ann owner', 'cat member']);
    expect(await listMine(db, 'bob')).toEqual([]);
    expect(memberCount()).toBe(2);
    expect(listCount('bob')).toBe(0);
  });

  it('means they can no longer see or change the list', async () => {
    await remove();

    await expect(listItems(db, 'bob', LIST)).rejects.toThrow('LIST_NOT_FOUND');
    await expect(
      addItem(db, 'bob', { listId: LIST, id: LIST, name: 'Milk', at: 1 }),
    ).rejects.toThrow('LIST_NOT_FOUND');
  });

  it('keeps what they added', async () => {
    await addItem(db, 'bob', { listId: LIST, id: LIST, name: 'Milk', at: Date.now() });
    await remove();

    expect(await listItems(db, 'ann', LIST)).toMatchObject([{ addedByName: 'Bob' }]);
  });

  it('revokes their invites, so they cannot let themselves back in', async () => {
    for (let i = 0; i < 4; i++) await createInvite(db, 'bob', LIST);
    await createInvite(db, 'cat', LIST);
    await remove();

    expect(await listPendingInvites(db, 'ann', LIST)).toMatchObject([{ sentByName: 'Cat' }]);
  });

  it('is only for the owner', async () => {
    await expect(remove('cat', 'bob')).rejects.toThrow('NOT_ALLOWED');
    await expect(remove('ann', 'bob')).rejects.toThrow('NOT_ALLOWED');
    await expect(remove('bob', 'bob')).rejects.toThrow('NOT_ALLOWED');
    await expect(remove('bob', 'dan')).rejects.toThrow('LIST_NOT_FOUND');
    expect(await people()).toHaveLength(3);
  });

  it('does not take the owner off their own list', async () => {
    await expect(remove('ann')).rejects.toThrow('NOT_ALLOWED');
    expect(await people()).toHaveLength(3);
  });

  it.each(['dan', '', 'a#b'])('is fine if they are not on it (%j)', async (id) => {
    expect(await remove(id)).toBe(id);
    expect(memberCount()).toBe(3);
  });

  it('can be sent again to finish, if it stopped before revoking invites', async () => {
    await createInvite(db, 'bob', LIST);
    db.rows.delete(`LIST#${LIST} MEMBER#bob`);
    await remove();

    expect(await listPendingInvites(db, 'ann', LIST)).toEqual([]);
  });

  it('works for someone whose account has gone', async () => {
    db.rows.delete('USER#bob PROFILE');
    await remove();

    expect(await people()).toEqual(['ann owner', 'cat member']);
    expect(db.get(profileKey('bob'))).toBeUndefined();
    expect(memberCount()).toBe(2);
  });

  it('is refused if they gave the list away at that moment', async () => {
    meanwhile(() => {
      db.put({ ...db.get(listKey(LIST)), ...listKey(LIST), ownerId: 'cat' });
    });

    await expect(remove()).rejects.toThrow('NOT_ALLOWED');
    expect(memberCount()).toBe(3);
  });

  it('never removes someone made the owner at that moment', async () => {
    meanwhile(() => {
      db.put({ ...db.get(memberKey(LIST, 'bob')), ...memberKey(LIST, 'bob'), role: 'owner' });
    });

    await expect(remove()).rejects.toThrow('NOT_ALLOWED');
    expect(db.get(memberKey(LIST, 'bob'))).toBeDefined();
  });

  it('says so if the list is deleted at that moment', async () => {
    meanwhile(() => db.rows.delete(`LIST#${LIST} META`));

    await expect(remove()).rejects.toThrow('LIST_NOT_FOUND');
  });

  it('goes wrong when the table does', async () => {
    db.fail = (command) => command instanceof TransactWriteCommand;

    await expect(remove()).rejects.toThrow('DynamoDB is down');
  });
});

describe('leaveList', () => {
  it('takes a member off the list', async () => {
    expect(await leave()).toBe(LIST);
    expect(await people()).toEqual(['ann owner', 'cat member']);
    expect(memberCount()).toBe(2);
    expect(listCount('bob')).toBe(0);
  });

  it('is not for the owner, who deletes it or gives it away instead', async () => {
    await expect(leave('ann')).rejects.toThrow('NOT_ALLOWED');
    expect(await people()).toHaveLength(3);
  });

  it('is not for people who are not on it', async () => {
    await expect(leave('dan')).rejects.toThrow('LIST_NOT_FOUND');
  });

  it('never lets someone go who is made the owner at that moment', async () => {
    meanwhile(() => {
      db.put({ ...db.get(memberKey(LIST, 'bob')), ...memberKey(LIST, 'bob'), role: 'owner' });
    });

    await expect(leave()).rejects.toThrow('NOT_ALLOWED');
  });
});

describe('transferOwnership', () => {
  it('makes the other person the owner, and the owner a member', async () => {
    expect(await transfer()).toMatchObject({ id: LIST, role: 'member' });
    expect(await people()).toEqual(['bob owner', 'cat member', 'ann member']);
    expect(db.get(listKey(LIST))).toMatchObject({ ownerId: 'bob', memberCount: 3 });
  });

  it('gives them everything an owner can do, and takes it from the other', async () => {
    await transfer();

    await expect(deleteList(db, 'ann', LIST)).rejects.toThrow('NOT_ALLOWED');
    await expect(transfer('cat', 'ann')).rejects.toThrow('NOT_ALLOWED');
    await leave('ann');
    await remove('cat', 'bob');
    expect(await deleteList(db, 'bob', LIST)).toBe(LIST);
  });

  it('is only for the owner', async () => {
    await expect(transfer('bob', 'bob')).rejects.toThrow('NOT_ALLOWED');
    await expect(transfer('cat', 'bob')).rejects.toThrow('NOT_ALLOWED');
    await expect(transfer('bob', 'dan')).rejects.toThrow('LIST_NOT_FOUND');
    expect(await people()).toContain('ann owner');
  });

  it('is not to themselves', async () => {
    await expect(transfer('ann')).rejects.toThrow('NOT_ALLOWED');
  });

  it.each(['dan', '', 'a#b'])('is only to someone on the list (%j)', async (id) => {
    await expect(transfer(id)).rejects.toThrow('MEMBER_NOT_FOUND');
    expect(await people()).toContain('ann owner');
    expect(db.get(memberKey(LIST, 'dan'))).toBeUndefined();
  });

  it('is refused if they gave it to someone else at that moment', async () => {
    meanwhile(() => {
      db.put({ ...db.get(listKey(LIST)), ...listKey(LIST), ownerId: 'cat' });
    });

    await expect(transfer()).rejects.toThrow('NOT_ALLOWED');
    expect(db.get(memberKey(LIST, 'bob'))).toMatchObject({ role: 'member' });
  });

  it('goes wrong when the table does', async () => {
    db.fail = (command) => command instanceof TransactWriteCommand;

    await expect(transfer()).rejects.toThrow('DynamoDB is down');
  });
});
