import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../graphql/fake-db';
import { addsKey } from '../graphql/keys';
import { forgetAdds, noteAdd, readAdds } from './adds';

const LIST = '00000000-0000-4000-8000-000000000001';
const NOW = 1_800_000_000_000;

let db: FakeDb;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  db = new FakeDb();
});
afterEach(() => {
  vi.useRealTimers();
});

const addAt = async (ms: number, who: string) => {
  await noteAdd(db, LIST, who, NOW + ms);
  return NOW + ms;
};

describe('items added to a list', () => {
  it('are counted by who added them, until it has been quiet', async () => {
    const first = await addAt(0, 'ann');
    await addAt(1, 'ann');
    const last = await addAt(2, 'bob');

    expect(await readAdds(db, LIST, first)).toBeUndefined();
    expect(await readAdds(db, LIST, last)).toEqual(
      new Map([
        ['ann', 2],
        ['bob', 1],
      ]),
    );
  });

  it('are told about once', async () => {
    const only = await addAt(0, 'ann');
    expect(await forgetAdds(db, LIST, only)).toBe(true);

    expect(await readAdds(db, LIST, only)).toBeUndefined();
    expect(await forgetAdds(db, LIST, only)).toBe(false);
  });

  it('start again from nothing after that', async () => {
    await forgetAdds(db, LIST, await addAt(0, 'ann'));

    expect(await readAdds(db, LIST, await addAt(9, 'ann'))).toEqual(new Map([['ann', 1]]));
  });

  it('are not forgotten if another has been added just then', async () => {
    const first = await addAt(0, 'ann');
    const second = await addAt(5, 'ann');

    expect(await forgetAdds(db, LIST, first)).toBe(false);
    expect(await readAdds(db, LIST, second)).toEqual(new Map([['ann', 2]]));
  });

  it('are forgotten in the end if nobody ever is told', async () => {
    await addAt(0, 'ann');

    expect([...db.rows.values()][0]?.expiresAt).toBe(NOW / 1000 + 24 * 60 * 60);
  });

  it('wait for the last of them, even if they are noted out of order', async () => {
    const last = await addAt(2, 'ann');
    const first = await addAt(1, 'bob');

    expect(await readAdds(db, LIST, first)).toBeUndefined();
    expect(await readAdds(db, LIST, last)).toEqual(
      new Map([
        ['ann', 1],
        ['bob', 1],
      ]),
    );
  });

  it('are kept even if people are told about the later ones just as an earlier one is noted', async () => {
    const later = await addAt(2, 'ann');
    let updates = 0;
    db.fail = (command) => {
      // Between the two writes of the earlier add, people hear about the later one.
      if (command.constructor.name === 'UpdateCommand' && ++updates === 2)
        db.rows.delete(`${addsKey(LIST).pk} ${addsKey(LIST).sk}`);
      return false;
    };
    const earlier = await addAt(1, 'bob');

    expect(await readAdds(db, LIST, later)).toBeUndefined();
    expect(await readAdds(db, LIST, earlier)).toEqual(new Map([['bob', 1]]));
  });

  it('fail if the table does', async () => {
    const at = await addAt(0, 'ann');
    db.fail = (command) => command.constructor.name === 'DeleteCommand';

    await expect(forgetAdds(db, LIST, at)).rejects.toThrow('DynamoDB is down');
  });
});
