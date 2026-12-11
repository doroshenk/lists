import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from './fake-db';
import {
  acceptInvite,
  createInvite,
  declineInvite,
  hashOf,
  listPendingInvites,
  readInvite,
  revokeInvite,
} from './invites';
import { byUser, inviteKey, listKey, memberKey, profileKey } from './keys';
import { createList, deleteList, listMine } from './lists';

const LIST = '00000000-0000-4000-8000-000000000001';
const OTHER_LIST = '00000000-0000-4000-8000-000000000002';
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

let db: FakeDb;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  db = new FakeDb();
  for (const [id, displayName] of [
    ['ann', 'Ann'],
    ['bob', 'Bob'],
    ['cat', 'Cat'],
    ['dan', 'Dan'],
  ] as const)
    db.put({ ...profileKey(id), displayName });
  await createList(db, 'ann', { id: LIST, name: 'Costco', icon: '🛒' });
  for (const id of ['bob', 'cat'])
    db.put({ ...memberKey(LIST, id), ...byUser(id, LIST), role: 'member', joinedAt: 5 });
});
afterEach(() => {
  vi.useRealTimers();
});

const invite = (user = 'ann') => createInvite(db, user, LIST);
const pending = (user = 'ann', listId = LIST) => listPendingInvites(db, user, listId);
const revoke = (inviteId: string, user = 'ann', listId = LIST) =>
  revokeInvite(db, user, { listId, inviteId });
const setMembers = (memberCount: number) => {
  db.put({ ...db.get(listKey(LIST)), memberCount });
};

describe('createInvite', () => {
  it('gives a link token that nobody could guess, and says when it expires', async () => {
    const { token, invite: made } = await invite();

    expect(token).toMatch(/^[\w-]{43}$/);
    expect(made).toEqual({
      id: hashOf(token),
      sentByName: 'Ann',
      sentByMe: true,
      createdAt: NOW,
      expiresAt: NOW + 7 * DAY,
    });
  });

  it('gives a different one each time', async () => {
    expect((await invite()).token).not.toBe((await invite()).token);
  });

  it('keeps only a hash of the token, so reading the table gives nobody a way in', async () => {
    const { token } = await invite();

    expect(JSON.stringify([...db.rows])).not.toContain(token);
    expect(db.get(inviteKey(hashOf(token)))).toMatchObject({
      sentBy: 'ann',
      expiresAt: (NOW + 7 * DAY) / 1000,
    });
  });

  it('is for any member', async () => {
    expect((await invite('bob')).invite).toMatchObject({ sentByName: 'Bob' });
  });

  it('is not for anyone else', async () => {
    await expect(invite('dan')).rejects.toThrow('LIST_NOT_FOUND');
  });

  it('is refused once there are 20 members', async () => {
    setMembers(19);
    await invite();
    setMembers(20);

    await expect(invite()).rejects.toThrow('TOO_MANY_MEMBERS');
    expect(await pending()).toHaveLength(1);
  });

  it.each([
    ['the list is deleted', listKey(LIST)],
    ['they are removed from it', memberKey(LIST, 'bob')],
  ])('is refused if %s at that moment', async (_, key) => {
    db.fail = (command) => {
      if (command instanceof TransactWriteCommand) db.rows.delete(`${key.pk} ${key.sk}`);
      return false;
    };

    await expect(invite('bob')).rejects.toThrow('LIST_NOT_FOUND');
    expect(db.keys().some((key) => key.startsWith('INVITE'))).toBe(false);
  });

  it('tries again when something else is changing the list', async () => {
    const send = db.client.send;
    let busy = 2;
    vi.spyOn(db.client, 'send').mockImplementation((command) => {
      if (command instanceof TransactWriteCommand && busy-- > 0)
        return Promise.reject(
          new TransactionCanceledException({
            message: 'busy',
            $metadata: {},
            CancellationReasons: [{ Code: 'TransactionConflict' }, { Code: 'None' }],
          }),
        );
      return send(command);
    });
    await invite();

    expect(await pending()).toHaveLength(1);
  });

  it('goes wrong when the table does', async () => {
    db.fail = (command) => command instanceof TransactWriteCommand;

    await expect(invite()).rejects.toThrow('DynamoDB is down');
  });
});

describe('listPendingInvites', () => {
  it('shows every invite still to be answered, oldest first', async () => {
    const ids: string[] = [];
    for (const user of ['ann', 'bob', 'ann', 'cat', 'ann']) {
      ids.push((await invite(user)).invite.id);
      vi.setSystemTime(Date.now() + 1000);
    }
    const invites = await pending('bob');

    expect(invites.map(({ id }) => id)).toEqual(ids);
    expect(invites.map(({ sentByMe }) => sentByMe)).toEqual([false, true, false, false, false]);
    expect(invites.map(({ sentByName }) => sentByName)).toEqual([
      'Ann',
      'Bob',
      'Ann',
      'Cat',
      'Ann',
    ]);
  });

  it('leaves out any that have expired but are not yet gone', async () => {
    await invite();
    vi.setSystemTime(NOW + 7 * DAY);

    expect(await pending()).toEqual([]);
  });

  it('shows only those for this list', async () => {
    await invite();
    await createList(db, 'ann', { id: OTHER_LIST, name: 'Target', icon: '🎯' });

    expect(await pending('ann', OTHER_LIST)).toEqual([]);
  });

  it('copes when whoever sent one has deleted their account', async () => {
    await invite('bob');
    db.rows.delete('USER#bob PROFILE');

    expect(await pending()).toMatchObject([{ sentByName: null }]);
  });

  it('is only for people on the list', async () => {
    await expect(pending('dan')).rejects.toThrow('LIST_NOT_FOUND');
  });
});

describe('revokeInvite', () => {
  it.each([
    ['the owner their own', 'ann', 'ann'],
    ["the owner a member's", 'bob', 'ann'],
    ['a member their own', 'bob', 'bob'],
  ])('lets %s', async (_, sender, revoker) => {
    const { id } = (await invite(sender)).invite;

    expect(await revoke(id, revoker)).toBe(id);
    expect(await pending()).toEqual([]);
  });

  it.each(['ann', 'cat'])("does not let a member revoke another's (%s)", async (sender) => {
    const { id } = (await invite(sender)).invite;

    await expect(revoke(id, 'bob')).rejects.toThrow('NOT_ALLOWED');
    expect(await pending()).toHaveLength(1);
  });

  it('is fine if it has already gone', async () => {
    const { id } = (await invite()).invite;
    await revoke(id);

    expect(await revoke(id)).toBe(id);
  });

  it.each(['x', 'a#b', ''])('is fine with an id that never was (%j)', async (id) => {
    expect(await revoke(id)).toBe(id);
  });

  it('is not for people who are not on the list', async () => {
    const { id } = (await invite()).invite;

    await expect(revoke(id, 'dan')).rejects.toThrow('LIST_NOT_FOUND');
    expect(await pending()).toHaveLength(1);
  });

  it("does not reach another list's invites", async () => {
    const { id } = (await invite()).invite;
    await createList(db, 'dan', { id: OTHER_LIST, name: 'Target', icon: '🎯' });
    await revoke(id, 'dan', OTHER_LIST);

    expect(await pending()).toHaveLength(1);
  });
});

/** Every way for an invite to be no good any more, or never to have been. */
const noGood: [string, (token: string) => unknown][] = [
  ['expired', () => vi.setSystemTime(NOW + 7 * DAY)],
  ['been revoked', (token) => revoke(hashOf(token))],
  ['been accepted by someone else', (token) => acceptInvite(db, 'eve', token)],
  ['been declined', (token) => declineInvite(db, 'eve', token)],
  ['lost its list', () => deleteList(db, 'ann', LIST)],
  ['lost its list this moment', () => db.rows.delete(`LIST#${LIST} META`)],
];

describe('readInvite', () => {
  it('says what the invite is to', async () => {
    const { token } = await invite('bob');

    expect(await readInvite(db, 'dan', token)).toEqual({
      listId: LIST,
      listName: 'Costco',
      icon: '🛒',
      activeCount: 0,
      members: [
        { id: 'ann', displayName: 'Ann', role: 'owner', joinedAt: NOW },
        { id: 'bob', displayName: 'Bob', role: 'member', joinedAt: 5 },
        { id: 'cat', displayName: 'Cat', role: 'member', joinedAt: 5 },
      ],
      sentByName: 'Bob',
      expiresAt: NOW + 7 * DAY,
      alreadyMember: false,
    });
  });

  it('says so to someone already on the list', async () => {
    const { token } = await invite();

    expect(await readInvite(db, 'bob', token)).toMatchObject({ alreadyMember: true });
  });

  it.each(noGood)('refuses one that has %s', async (_, spoil) => {
    const { token } = await invite();
    await spoil(token);

    await expect(readInvite(db, 'dan', token)).rejects.toThrow('INVITE_NOT_FOUND');
  });

  it.each(['', 'a#b', 'no-such-token'])('refuses one that never was (%j)', async (token) => {
    await expect(readInvite(db, 'dan', token)).rejects.toThrow('INVITE_NOT_FOUND');
  });

  it("does not take an invite's id for its token", async () => {
    const { id } = (await invite()).invite;

    await expect(readInvite(db, 'dan', id)).rejects.toThrow('INVITE_NOT_FOUND');
  });
});

describe('acceptInvite', () => {
  const accept = (token: string, user = 'dan') => acceptInvite(db, user, token);

  it('puts them on the list as a member', async () => {
    const { token } = await invite();

    expect(await accept(token)).toMatchObject({ id: LIST, name: 'Costco', role: 'member' });
    expect(await listMine(db, 'dan')).toHaveLength(1);
    expect(db.get(memberKey(LIST, 'dan'))).toMatchObject({ role: 'member', joinedAt: NOW });
    expect(db.get(listKey(LIST))).toMatchObject({ memberCount: 2 });
    expect(db.get(profileKey('dan'))).toMatchObject({ displayName: 'Dan', listCount: 1 });
  });

  it('works once', async () => {
    const { token } = await invite();
    await accept(token);

    await expect(accept(token, 'eve')).rejects.toThrow('INVITE_NOT_FOUND');
    expect(await listMine(db, 'eve')).toEqual([]);
  });

  it.each(noGood)('refuses one that has %s', async (_, spoil) => {
    const { token } = await invite();
    await spoil(token);

    await expect(accept(token)).rejects.toThrow('INVITE_NOT_FOUND');
    expect(await listMine(db, 'dan')).toEqual([]);
  });

  it('refuses one that goes at that very moment', async () => {
    const { token } = await invite();
    db.fail = (command) => {
      if (command instanceof TransactWriteCommand) db.rows.delete(`INVITE#${hashOf(token)} INVITE`);
      return false;
    };

    await expect(accept(token)).rejects.toThrow('INVITE_NOT_FOUND');
    expect(db.get(memberKey(LIST, 'dan'))).toBeUndefined();
  });

  it('refuses one to a list that goes at that very moment', async () => {
    const { token } = await invite();
    db.fail = (command) => {
      if (command instanceof TransactWriteCommand) db.rows.delete(`LIST#${LIST} META`);
      return false;
    };

    await expect(accept(token)).rejects.toThrow('INVITE_NOT_FOUND');
    expect(db.get(memberKey(LIST, 'dan'))).toBeUndefined();
  });

  it('keeps the invite for someone else if they are already on the list', async () => {
    const { token } = await invite();

    await expect(accept(token, 'bob')).rejects.toThrow('ALREADY_MEMBER');
    expect(db.get(memberKey(LIST, 'bob'))).toMatchObject({ joinedAt: 5 });
    expect(await pending()).toHaveLength(1);
  });

  it('never makes the owner a member', async () => {
    const { token } = await invite();

    await expect(accept(token, 'ann')).rejects.toThrow('ALREADY_MEMBER');
    expect(db.get(memberKey(LIST, 'ann'))).toMatchObject({ role: 'owner' });
  });

  it('is refused once there are 20 members', async () => {
    const [{ token: first }, { token: second }] = [await invite(), await invite()];
    setMembers(19);
    await accept(first);

    await expect(accept(second, 'eve')).rejects.toThrow('TOO_MANY_MEMBERS');
    expect(db.get(memberKey(LIST, 'eve'))).toBeUndefined();
    expect(await pending()).toHaveLength(1);
  });

  it('is refused for someone on 50 lists already', async () => {
    db.put({ ...profileKey('dan'), displayName: 'Dan', listCount: 50 });
    const { token } = await invite();

    await expect(accept(token)).rejects.toThrow('TOO_MANY_LISTS');
    expect(db.get(memberKey(LIST, 'dan'))).toBeUndefined();
    expect(await pending()).toHaveLength(1);
  });

  it('goes wrong when the table does', async () => {
    const { token } = await invite();
    db.fail = (command) => command instanceof TransactWriteCommand;

    await expect(accept(token)).rejects.toThrow('DynamoDB is down');
  });
});

describe('declineInvite', () => {
  it('closes the invite', async () => {
    const { token } = await invite();

    expect(await declineInvite(db, 'dan', token)).toBe(true);
    expect(await pending()).toEqual([]);
  });

  it('keeps the invite for someone else if they are already on the list', async () => {
    const { token } = await invite();

    await expect(declineInvite(db, 'bob', token)).rejects.toThrow('ALREADY_MEMBER');
    expect(await pending()).toHaveLength(1);
  });

  it('is fine if it has already gone', async () => {
    expect(await declineInvite(db, 'dan', 'no-such-token')).toBe(true);
  });
});

describe('deleting a list', () => {
  it('deletes its invites', async () => {
    await invite();
    await deleteList(db, 'ann', LIST);

    expect(db.keys().some((key) => key.startsWith('INVITE'))).toBe(false);
  });
});
