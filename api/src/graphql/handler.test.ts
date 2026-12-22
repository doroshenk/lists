import { BatchGetCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from './db';
import { FakeDb } from './fake-db';
import { FakePhotos } from './fake-photos';
import { makeHandler as makeRealHandler, type Backend } from './handler';
import type { PhotoUpload } from './item-photo';

afterEach(() => {
  vi.restoreAllMocks();
});

const answering = (answer: object) => ({
  tableName: 'table',
  client: { send: vi.fn(() => Promise.resolve(answer)) },
});
const request = (parentTypeName: string, fieldName: string, args: object = {}, sub = 'u1') => ({
  info: { parentTypeName, fieldName },
  arguments: args,
  identity: { sub, username: `name-${sub}` },
});

const tell = vi.fn<Backend['tell']>();
beforeEach(() => {
  tell.mockReset().mockResolvedValue();
});
const deleteUser = vi.fn<Backend['deleteUser']>();
const forgetSignIns = vi.fn<Backend['directory']['forgetSignIns']>();
const directory = {
  accounts: () =>
    Promise.resolve([
      {
        username: 'name-u2',
        id: 'u2',
        email: 'u2@example.com',
        createdAt: 0,
        google: false,
        enabled: true,
      },
    ]),
  signIns: () => Promise.resolve([]),
  forgetSignIns,
  block: vi.fn<Backend['directory']['block']>(),
  unblock: vi.fn<Backend['directory']['unblock']>(),
};
const makeHandler = (db: Db, photos = new FakePhotos()) =>
  makeRealHandler(db, { photos, pushKey: 'the-public-key', tell, deleteUser, directory });

describe('GraphQL handler', () => {
  it('answers me for the signed-in person', async () => {
    const handler = makeHandler(answering({ Item: { displayName: 'Alex' } }));

    expect(await handler(request('Query', 'me'))).toEqual({ id: 'u1', displayName: 'Alex' });
  });

  it('notes that someone was active after a request that worked', async () => {
    const db = new FakeDb();
    const handler = makeHandler(db);

    await handler(request('Query', 'lists'));
    await expect(handler(request('Query', 'items', { listId: 'nope' }, 'u2'))).rejects.toThrow();

    expect(typeof db.get({ pk: 'USER#u1', sk: 'ACTIVE' })?.at).toBe('number');
    expect(db.get({ pk: 'USER#u2', sk: 'ACTIVE' })).toBeUndefined();
  });

  it('saves a display name', async () => {
    const handler = makeHandler(answering({}));

    expect(
      await handler(request('Mutation', 'updateDisplayName', { displayName: 'Alex' })),
    ).toEqual({ id: 'u1', displayName: 'Alex' });
  });

  it('notes what went wrong on a phone, and nothing about who it was', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue();
    const report = { name: 'TypeError', where: '/lists/:id', stack: 'a@/assets/index.js:1:2' };

    expect(await makeHandler(new FakeDb())(request('Mutation', 'reportError', report))).toBe(true);
    expect(log).toHaveBeenCalledExactlyOnceWith(`CLIENT_ERROR ${JSON.stringify(report)}`);
  });

  it('deletes an account', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#u1', sk: 'PROFILE', displayName: 'Alex' });

    expect(await makeHandler(db)(request('Mutation', 'deleteAccount'))).toBe(true);
    expect(db.keys()).toEqual(['USER#u1 DELETED']);
    expect(forgetSignIns).toHaveBeenCalledExactlyOnceWith('name-u1');
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith('name-u1');
    // Cognito last, so that it can be sent again if it stops half way.
    expect(forgetSignIns.mock.invocationCallOrder[0]).toBeLessThan(
      deleteUser.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('does not note a deleted account as active, as its sign-in lasts an hour', async () => {
    const db = new FakeDb();
    const handler = makeHandler(db);
    await handler(request('Mutation', 'deleteAccount'));

    await handler(request('Query', 'lists'));

    expect(db.keys()).toEqual(['USER#u1 DELETED']);
  });

  it('refuses changes from someone whose account is deleted, as their sign-in lasts an hour', async () => {
    const db = new FakeDb();
    const handler = makeHandler(db);
    const listId = '00000000-0000-4000-8000-000000000001';
    await handler(request('Mutation', 'deleteAccount'));

    for (const [field, args] of [
      ['createList', { id: listId, name: 'Costco', icon: '🛒' }],
      ['updateDisplayName', { displayName: 'Alex' }],
      ['acceptInvite', { token: 'abc' }],
    ] as const)
      await expect(handler(request('Mutation', field, args))).rejects.toThrow('ACCOUNT_DELETED');
    expect(db.keys().filter((key) => !key.endsWith(' DELETED'))).toEqual([]);
    // Someone else is not affected.
    await handler(
      request('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' }, 'u2'),
    );
  });

  it('refuses everything from someone an admin has blocked, at once', async () => {
    const db = new FakeDb();
    const handler = makeHandler(db);
    const admin = { ...request('Mutation', 'adminBlock', { userId: 'u2' }) };
    admin.identity = { ...admin.identity, groups: ['admins'] } as typeof admin.identity;

    expect(await handler(admin)).toBe(true);

    for (const [type, field] of [
      ['Query', 'lists'],
      ['Query', 'me'],
      ['Mutation', 'updateDisplayName'],
      ['Subscription', 'myListsChanged'],
    ] as const)
      await expect(
        handler(request(type, field, { displayName: 'Sam', userId: 'u2' }, 'u2')),
        field,
      ).rejects.toThrow('ACCOUNT_BLOCKED');
    // Someone else is not affected.
    expect(await handler(request('Query', 'lists'))).toEqual([]);
    // They may still delete their own account.
    expect(await handler(request('Mutation', 'deleteAccount', {}, 'u2'))).toBe(true);
    expect(db.get({ pk: 'USER#u2', sk: 'BLOCKED' })).toBeUndefined();
  });

  it('still refuses someone blocked when DynamoDB is too busy to read every row at once', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#u2', sk: 'BLOCKED', at: 0 });
    const send = db.client.send.bind(db.client);
    // A batch read may hand keys back unread, without an error, when it is throttled.
    vi.spyOn(db.client, 'send').mockImplementation((command) =>
      command instanceof BatchGetCommand
        ? Promise.resolve({ Responses: {}, UnprocessedKeys: command.input.RequestItems })
        : send(command),
    );

    await expect(makeHandler(db)(request('Query', 'lists', {}, 'u2'))).rejects.toThrow(
      'ACCOUNT_BLOCKED',
    );
  });

  it('lets someone send a deletion again that stopped half way', async () => {
    const db = new FakeDb();
    db.put({ pk: 'USER#u1', sk: 'DELETED' });

    expect(await makeHandler(db)(request('Mutation', 'deleteAccount'))).toBe(true);
  });

  it('does not delete an account if it cannot tell whose it is', async () => {
    vi.spyOn(console, 'error').mockReturnValue();
    const nameless = { ...request('Mutation', 'deleteAccount'), identity: { sub: 'u1' } };

    await expect(makeHandler(new FakeDb())(nameless)).rejects.toThrow('SOMETHING_WENT_WRONG');
  });

  it('makes, changes, shows and deletes a list', async () => {
    const handler = makeHandler(new FakeDb());
    const listId = '00000000-0000-4000-8000-000000000001';
    const send = (type: string, field: string, args = {}) => handler(request(type, field, args));

    await send('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' });
    await send('Mutation', 'renameList', { listId, name: 'Groceries' });
    await send('Mutation', 'setListIcon', { listId, icon: '🔨' });
    await send('Mutation', 'setListTheme', { listId, theme: 'teal' });
    await send('Mutation', 'setListMuted', { listId, muted: true });
    expect(await send('Query', 'lists')).toMatchObject([
      { name: 'Groceries', icon: '🔨', theme: 'teal', muted: true },
    ]);
    expect(await send('Mutation', 'deleteList', { listId })).toBe(listId);
    expect(await send('Query', 'lists')).toEqual([]);
  });

  it('adds, changes, shows, deletes and clears items', async () => {
    const handler = makeHandler(new FakeDb());
    const listId = '00000000-0000-4000-8000-000000000001';
    const itemId = '00000000-0000-4000-8000-000000000002';
    const send = (type: string, field: string, args = {}) => handler(request(type, field, args));

    await send('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' });
    await send('Mutation', 'addItem', { listId, id: itemId, name: 'Milk', at: 1 });
    await send('Mutation', 'editItem', { listId, itemId, changes: { checked: true }, at: 2 });
    expect(await send('Query', 'items', { listId })).toMatchObject([
      { name: { value: 'Milk' }, checked: { value: true } },
    ]);
    expect(await send('Mutation', 'clearChecked', { listId, itemIds: [itemId] })).toEqual([itemId]);
    expect(await send('Mutation', 'deleteItem', { listId, itemId })).toBe(itemId);
    expect(await send('Query', 'items', { listId })).toEqual([]);
  });

  it('makes, shows and revokes an invite', async () => {
    const handler = makeHandler(new FakeDb());
    const listId = '00000000-0000-4000-8000-000000000001';
    const send = (type: string, field: string, args = {}) => handler(request(type, field, args));

    await send('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' });
    await send('Mutation', 'createInvite', { listId });
    const invites = (await send('Query', 'invites', { listId })) as { id: string }[];
    expect(invites).toHaveLength(1);
    const inviteId = invites[0]?.id;
    expect(await send('Mutation', 'revokeInvite', { listId, inviteId })).toBe(inviteId);
    expect(await send('Query', 'invites', { listId })).toEqual([]);
  });

  it('shows, accepts and declines an invite', async () => {
    const handler = makeHandler(new FakeDb());
    const listId = '00000000-0000-4000-8000-000000000001';
    const send = (type: string, field: string, args: object, sub: string) =>
      handler(request(type, field, args, sub));
    const invite = async () =>
      (await send('Mutation', 'createInvite', { listId }, 'u1')) as { token: string };

    await send('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' }, 'u1');
    const { token } = await invite();
    expect(await send('Query', 'invite', { token }, 'u2')).toMatchObject({ listName: 'Costco' });
    expect(await send('Mutation', 'acceptInvite', { token }, 'u2')).toMatchObject({ id: listId });
    const { token: another } = await invite();
    expect(await send('Mutation', 'declineInvite', { token: another }, 'u3')).toBe(true);
  });

  it('gives a list away, removes someone and leaves', async () => {
    const handler = makeHandler(new FakeDb());
    const listId = '00000000-0000-4000-8000-000000000001';
    const send = (field: string, args: object, sub: string) =>
      handler(request('Mutation', field, args, sub));

    await send('createList', { id: listId, name: 'Costco', icon: '🛒' }, 'u1');
    for (const sub of ['u2', 'u3']) {
      const { token } = (await send('createInvite', { listId }, 'u1')) as { token: string };
      await send('acceptInvite', { token }, sub);
    }
    expect(await send('transferOwnership', { listId, memberId: 'u2' }, 'u1')).toMatchObject({
      role: 'member',
    });
    expect(await send('removeMember', { listId, memberId: 'u3' }, 'u2')).toBe('u3');
    expect(await send('leaveList', { listId }, 'u1')).toBe(listId);
  });

  it('puts photos on items', async () => {
    const photos = new FakePhotos();
    const handler = makeHandler(new FakeDb(), photos);
    const listId = '00000000-0000-4000-8000-000000000001';
    const itemId = '00000000-0000-4000-8000-000000000002';
    const at = 1;
    await handler(request('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' }));
    await handler(request('Mutation', 'addItem', { listId, id: itemId, name: 'Milk', at }));

    const { id, fields } = (await handler(
      request('Mutation', 'startPhotoUpload', { listId }),
    )) as PhotoUpload;
    photos.names.add(fields[0]?.value ?? '');
    expect(
      await handler(request('Mutation', 'setItemPhoto', { listId, itemId, photoId: id, at })),
    ).toMatchObject({ photo: { value: id } });
    expect(await handler(request('Query', 'photoUrls', { listId }))).toMatchObject([
      { itemId, photoId: id },
    ]);
    expect(
      await handler(request('Mutation', 'setItemPhoto', { listId, itemId, at: 2 })),
    ).toMatchObject({ photo: { value: null } });
  });

  describe('push notifications', () => {
    const listId = '00000000-0000-4000-8000-000000000001';
    const id = '00000000-0000-4000-8000-000000000002';
    const addItem = request('Mutation', 'addItem', { listId, id, name: 'Milk', at: 1 });
    const open = async (db = new FakeDb()) => {
      const handler = makeHandler(db);
      await handler(request('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' }));
      return handler;
    };

    it('are asked for when someone joins a list', async () => {
      const handler = await open();
      const { token } = (await handler(request('Mutation', 'createInvite', { listId }))) as {
        token: string;
      };
      expect(tell).not.toHaveBeenCalled();
      await handler(request('Mutation', 'acceptInvite', { token }, 'u2'));

      expect(tell).toHaveBeenCalledExactlyOnceWith({ kind: 'joined', listId, userId: 'u2' });
    });

    it('are asked for after five quiet minutes when an item is added, once', async () => {
      const handler = await open();
      await handler(addItem);
      await handler(addItem);

      expect(tell).toHaveBeenCalledExactlyOnceWith(
        { kind: 'added', listId, at: expect.any(Number) as number },
        300,
      );
    });

    it('do not stop anything if they cannot be asked for', async () => {
      const log = vi.spyOn(console, 'error').mockReturnValue();
      const db = new FakeDb();
      const handler = await open(db);
      tell.mockRejectedValue(new Error('SQS is down'));

      expect(await handler(addItem)).toMatchObject({ id });
      expect(log).toHaveBeenCalled();
      // Otherwise people would not hear about those added just before, either.
      expect(db.keys().filter((key) => key.endsWith('ADDS'))).toEqual([]);
    });
  });

  it('lets phones ask for push notifications, and stop', async () => {
    const db = new FakeDb();
    const handler = makeHandler(db);
    const endpoint = 'https://web.push.apple.com/abc';
    const p256dh = Buffer.alloc(65).toString('base64url');
    const auth = Buffer.alloc(16).toString('base64url');

    expect(await handler(request('Query', 'pushKey'))).toBe('the-public-key');
    await handler(request('Mutation', 'savePushSubscription', { endpoint, p256dh, auth }));
    // Besides the note that they were active.
    const pushRows = () => db.keys().filter((key) => !key.endsWith(' ACTIVE'));
    expect(pushRows()).toHaveLength(2);
    await handler(request('Mutation', 'removePushSubscription', { endpoint }));
    expect(pushRows()).toHaveLength(0);
  });

  it("lets people hear about changes to their own lists, and nobody else's", async () => {
    const handler = makeHandler(new FakeDb());

    expect(
      await handler(request('Subscription', 'myListsChanged', { userId: 'u1' }, 'u1')),
    ).toBeNull();
    await expect(
      handler(request('Subscription', 'myListsChanged', { userId: 'u1' }, 'u2')),
    ).rejects.toThrow('NOT_ALLOWED');
  });

  it('lets only people on a list hear about changes to it', async () => {
    const handler = makeHandler(new FakeDb());
    const listId = '00000000-0000-4000-8000-000000000001';
    await handler(request('Mutation', 'createList', { id: listId, name: 'Costco', icon: '🛒' }));

    expect(await handler(request('Subscription', 'listChanged', { listId }))).toBeNull();
    await expect(handler(request('Subscription', 'listChanged', { listId }, 'u2'))).rejects.toThrow(
      'LIST_NOT_FOUND',
    );
  });

  it.each([
    ['nobody', null],
    ['an empty id', { sub: '' }],
  ])('refuses a request from %s', async (_, identity) => {
    const db = answering({});

    await expect(makeHandler(db)({ ...request('Query', 'me'), identity })).rejects.toThrow(
      'NOT_SIGNED_IN',
    );
    expect(db.client.send).not.toHaveBeenCalled();
  });

  it.each([
    ['Query', 'updateDisplayName'],
    ['Query', 'toString'],
  ])('refuses a field it does not know (%s.%s)', async (type, field) => {
    vi.spyOn(console, 'error').mockReturnValue();

    await expect(makeHandler(answering({}))(request(type, field))).rejects.toThrow(
      'SOMETHING_WENT_WRONG',
    );
  });

  it('notes in its log when it refuses someone for reaching a limit, for the alarm', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue();
    const db = new FakeDb();
    db.put({ pk: 'USER#u1', sk: 'PROFILE', displayName: 'Alex', listCount: 50 });
    const handler = makeHandler(db);

    await expect(
      handler(
        request('Mutation', 'createList', {
          id: '00000000-0000-4000-8000-000000000001',
          name: 'One too many',
          icon: '🛒',
        }),
      ),
    ).rejects.toThrow('TOO_MANY_LISTS');
    await expect(handler(request('Query', 'items', { listId: 'nope' }))).rejects.toThrow(
      'LIST_NOT_FOUND',
    );

    expect(log).toHaveBeenCalledExactlyOnceWith(
      'LIMIT_REACHED {"limit":"TOO_MANY_LISTS","user":"u1"}',
    );
  });

  it('says what is wrong with what someone typed', async () => {
    await expect(
      makeHandler(answering({}))(request('Mutation', 'updateDisplayName', { displayName: ' ' })),
    ).rejects.toThrow('DISPLAY_NAME_REQUIRED');
  });

  it('logs unexpected errors, and tells the app nothing about them', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue();
    const failure = new Error('table arn:aws:secret is missing');
    const db = { tableName: 'table', client: { send: () => Promise.reject(failure) } };

    await expect(makeHandler(db)(request('Query', 'me'))).rejects.toThrow(/^SOMETHING_WENT_WRONG$/);
    expect(log).toHaveBeenCalledWith('Query.me failed', failure);
  });
});
