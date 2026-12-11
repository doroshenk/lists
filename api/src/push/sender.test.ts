import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../graphql/fake-db';
import { byPhone, byUser, listKey, memberKey, profileKey, pushKey } from '../graphql/keys';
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
const send = (message: object) => makeSender(db, post)(JSON.stringify(message));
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

  it('leaves alone anyone who has muted the list', async () => {
    change('ann', { muted: true });
    change('bob', { muted: false });
    await joined('cat');

    expect(pushed()).toEqual(['bob-phone: Cat joined Costco']);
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
    for (const who of people) at = await noteAdd(db, LIST, who);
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
    vi.spyOn(Date, 'now').mockReturnValueOnce(1).mockReturnValueOnce(2);
    await add('ann', 'ann');
    await added(1);
    expect(pushed()).toEqual([]);

    await added(2);
    expect(pushed()).toHaveLength(2);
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
