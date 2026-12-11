import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../graphql/fake-db';
import { noteAdd, takeAdds } from './adds';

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

const addAt = (ms: number, who: string) => {
  vi.setSystemTime(NOW + ms);
  return noteAdd(db, LIST, who);
};

describe('items added to a list', () => {
  it('are counted by who added them, until it has been quiet', async () => {
    const first = await addAt(0, 'ann');
    await addAt(1, 'ann');
    const last = await addAt(2, 'bob');

    expect(await takeAdds(db, LIST, first)).toBeUndefined();
    expect(await takeAdds(db, LIST, last)).toEqual(
      new Map([
        ['ann', 2],
        ['bob', 1],
      ]),
    );
  });

  it('are told about once', async () => {
    const only = await addAt(0, 'ann');
    await takeAdds(db, LIST, only);

    expect(await takeAdds(db, LIST, only)).toBeUndefined();
  });

  it('start again from nothing after that', async () => {
    await takeAdds(db, LIST, await addAt(0, 'ann'));

    expect(await takeAdds(db, LIST, await addAt(9, 'ann'))).toEqual(new Map([['ann', 1]]));
  });

  it('are not told about if another is added just then', async () => {
    const at = await addAt(0, 'ann');
    db.fail = (command) => {
      if (command.constructor.name !== 'DeleteCommand') return false;
      db.fail = () => false;
      for (const row of db.rows.values()) row.lastAt = NOW + 5;
      return false;
    };

    expect(await takeAdds(db, LIST, at)).toBeUndefined();
    expect(await takeAdds(db, LIST, NOW + 5)).toEqual(new Map([['ann', 1]]));
  });

  it('are forgotten in the end if nobody ever is told', async () => {
    await addAt(0, 'ann');

    expect([...db.rows.values()][0]?.expiresAt).toBe(NOW / 1000 + 24 * 60 * 60);
  });

  it('fail if the table does', async () => {
    const at = await addAt(0, 'ann');
    db.fail = (command) => command.constructor.name === 'DeleteCommand';

    await expect(takeAdds(db, LIST, at)).rejects.toThrow('DynamoDB is down');
  });
});
