import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from './fake-db';
import { createInvite, hashOf, listPendingInvites, revokeInvite } from './invites';
import { byUser, inviteKey, listKey, memberKey, profileKey } from './keys';
import { createList, deleteList } from './lists';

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

describe('deleting a list', () => {
  it('deletes its invites', async () => {
    await invite();
    await deleteList(db, 'ann', LIST);

    expect(db.keys().some((key) => key.startsWith('INVITE'))).toBe(false);
  });
});
