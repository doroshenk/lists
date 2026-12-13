import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../graphql/fake-db';
import {
  blockedKey,
  byPhone,
  byUser,
  listKey,
  memberKey,
  profileKey,
  pushKey,
} from '../graphql/keys';
import { noteAdd } from './adds';
import { makeSender, type PostPush } from './sender';

const LIST = '00000000-0000-4000-8000-000000000001';

const post = vi.fn<PostPush>();
let db: FakeDb;
beforeEach(() => {
  post.mockReset().mockResolvedValue('sent');
  db = new FakeDb();
  db.put({ ...listKey(LIST), name: 'Costco', icon: '🛒' });
  for (const [who, name] of [
    ['ann', 'Ann'],
    ['bob', 'Bob'],
    ['cat', 'Cat'],
  ] as const) {
    db.put(
      { ...profileKey(who), displayName: name },
      { ...memberKey(LIST, who), ...byUser(who, LIST), role: 'member', joinedAt: 1 },
    );
    givePhone(who, `${who}-phone`);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const givePhone = (who: string, phone: string) => {
  const keys = { p256dh: 'a key', auth: 'a secret' };
  db.put({ ...pushKey(who, phone), ...byPhone(who, phone), endpoint: phone, ...keys });
};
const change = (who: string, values: object) => {
  db.put({ ...db.get(memberKey(LIST, who)), ...memberKey(LIST, who), ...values });
};
const leave = (who: string) => {
  const { pk, sk } = memberKey(LIST, who);
  db.rows.delete(`${pk} ${sk}`);
};
const ready = vi.fn<() => Promise<void>>();
beforeEach(() => {
  ready.mockReset().mockResolvedValue();
});
const send = (message: object) => makeSender(db, post, ready)(JSON.stringify(message));
const joined = (userId: string) => send({ kind: 'joined', listId: LIST, userId });
const added = (at: number) => send({ kind: 'added', listId: LIST, at });
/** What was sent to which phone. */
const pushed = () =>
  post.mock.calls.map(([{ endpoint }, { title }]) => `${endpoint}: ${title}`).sort();

describe('when someone joins a list', () => {
  it('tells everyone else on it', async () => {
    await joined('cat');

    expect(pushed()).toEqual(['ann-phone: Cat joined Costco', 'bob-phone: Cat joined Costco']);
    expect(post.mock.calls[0]?.[0]).toEqual({
      endpoint: 'ann-phone',
      keys: { p256dh: 'a key', auth: 'a secret' },
    });
    expect(post.mock.calls[0]?.[1]).toMatchObject({ path: `/lists/${LIST}` });
  });

  it('tells nobody an admin has blocked, whose phones would still be listening', async () => {
    db.put({ ...blockedKey('bob'), at: 1 });
    await joined('cat');

    expect(pushed()).toEqual(['ann-phone: Cat joined Costco']);
  });

  it('reads the block strongly consistent, so a block just made already holds', async () => {
    const send = vi.spyOn(db.client, 'send');
    await joined('cat');

    const reads = send.mock.calls
      .map(([command]) => command)
      .filter((command) => command instanceof GetCommand);
    expect(reads.length).toBeGreaterThan(0);
    for (const { input } of reads) expect(input).toMatchObject({ ConsistentRead: true });
  });

  it('tells even those who do not want to hear about new items', async () => {
    change('ann', { muted: true });
    await joined('cat');

    expect(pushed()).toHaveLength(2);
  });

  it('says nothing if they have already left', async () => {
    leave('cat');
    await joined('cat');

    expect(pushed()).toEqual([]);
  });

  it('says nothing if the list has been deleted', async () => {
    const { pk, sk } = listKey(LIST);
    db.rows.delete(`${pk} ${sk}`);
    await joined('cat');

    expect(pushed()).toEqual([]);
  });

  it('copes with someone who has no name yet', async () => {
    db.put({ ...profileKey('cat') });
    await joined('cat');

    expect(pushed()[0]).toBe('ann-phone: Someone joined Costco');
  });
});

describe('when items are added to a list', () => {
  const add = async (...people: string[]) => {
    let at = 0;
    for (const who of people) await noteAdd(db, LIST, who, (at += 1));
    return at;
  };

  it('tells everyone but the person who added them', async () => {
    await added(await add('ann'));

    expect(pushed()).toEqual([
      'bob-phone: Ann added an item to Costco',
      'cat-phone: Ann added an item to Costco',
    ]);
  });

  it('says how many', async () => {
    await added(await add('ann', 'ann', 'ann'));

    expect(pushed()[0]).toBe('bob-phone: Ann added 3 items to Costco');
  });

  it('tells people who added some only about what the others added', async () => {
    await added(await add('ann', 'ann', 'bob'));

    expect(pushed()).toEqual([
      'ann-phone: Bob added an item to Costco',
      'bob-phone: Ann added 2 items to Costco',
      'cat-phone: 3 items were added to Costco',
    ]);
  });

  it('waits if more have been added since', async () => {
    await add('ann', 'ann');
    await added(1);
    expect(pushed()).toEqual([]);

    await added(2);
    expect(pushed()).toHaveLength(2);
  });

  it.each(['QueryCommand', 'BatchGetCommand', 'DeleteCommand'])(
    'can be told again if a %s fails before anyone is',
    async (name) => {
      const at = await add('ann');
      db.fail = (command) => command.constructor.name === name;
      await expect(added(at)).rejects.toThrow('DynamoDB is down');
      expect(pushed()).toEqual([]);
      db.fail = () => false;
      await added(at);

      expect(pushed()).toHaveLength(2);
    },
  );

  it('can be told again if it cannot get ready to send', async () => {
    const at = await add('ann');
    ready.mockRejectedValueOnce(new Error('No keys'));
    await expect(added(at)).rejects.toThrow('No keys');
    await added(at);

    expect(pushed()).toHaveLength(2);
  });

  it('does not tell people twice', async () => {
    const at = await add('ann');
    await added(at);
    await added(at);

    expect(pushed()).toHaveLength(2);
  });

  it('waits if another is added while the list is being read', async () => {
    const at = await add('ann');
    db.fail = (command) => {
      if (command.constructor.name === 'DeleteCommand')
        for (const row of db.rows.values()) if (row.sk === 'ADDS') row.lastAt = at + 5;
      return false;
    };
    await added(at);

    expect(pushed()).toEqual([]);
  });

  it('leaves alone anyone who has muted the list or left it', async () => {
    change('bob', { muted: true });
    leave('cat');
    await added(await add('ann'));

    expect(pushed()).toEqual([]);
  });
});

describe("someone's phones", () => {
  it('are all told', async () => {
    givePhone('ann', 'ann-tablet');
    await joined('cat');

    expect(pushed()).toHaveLength(3);
  });

  it('are forgotten once they stop listening', async () => {
    post.mockImplementation(({ endpoint }) =>
      Promise.resolve(endpoint === 'ann-phone' ? 'gone' : 'sent'),
    );
    await joined('cat');

    expect(db.get(pushKey('ann', 'ann-phone'))).toBeUndefined();
    expect(db.get(pushKey('bob', 'bob-phone'))).toBeDefined();
  });

  it('are told even if another cannot be reached, and are kept', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue();
    post.mockImplementation(({ endpoint }) =>
      endpoint === 'ann-phone' ? Promise.reject(new Error('busy')) : Promise.resolve('sent'),
    );
    await joined('cat');

    expect(pushed()).toHaveLength(2);
    expect(db.get(pushKey('ann', 'ann-phone'))).toBeDefined();
    expect(log).toHaveBeenCalledOnce();
  });
});
