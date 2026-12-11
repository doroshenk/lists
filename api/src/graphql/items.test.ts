import {
  GetCommand,
  PutCommand,
  TransactWriteCommand,
  type BatchGetCommand,
} from '@aws-sdk/lib-dynamodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from './fake-db';
import { addItem, clearChecked, deleteItem, editItem, listItems } from './items';
import { byUser, itemKey, listKey, memberKey, profileKey } from './keys';
import { createList, deleteList } from './lists';

const LIST = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const MILK = id(1);
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

let db: FakeDb;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  db = new FakeDb();
  db.put(
    { ...profileKey('ann'), displayName: 'Ann' },
    { ...profileKey('bob'), displayName: 'Bob' },
  );
  await createList(db, 'ann', { id: LIST, name: 'Costco', icon: '🛒' });
  db.put({ ...memberKey(LIST, 'bob'), ...byUser('bob', LIST), role: 'member', joinedAt: 5 });
});
afterEach(() => {
  vi.useRealTimers();
});

const add = (itemId = MILK, name = 'Milk', user = 'ann', at = NOW - 1000) =>
  addItem(db, user, { listId: LIST, id: itemId, name, at });
const edit = (changes: object, user = 'ann', at = NOW - 500, itemId = MILK) =>
  editItem(db, user, { listId: LIST, itemId, changes, at });
const remove = (itemId = MILK, user = 'ann') => deleteItem(db, user, { listId: LIST, itemId });
const clear = (itemIds: string[], user = 'ann') =>
  clearChecked(db, user, { listId: LIST, itemIds });
const row = (itemId = MILK) => db.get(itemKey(LIST, itemId));
const counts = () => {
  const list = db.get(listKey(LIST));
  return [list?.activeCount, list?.starredCount];
};
const setCounts = (activeCount: number) => {
  db.put({ ...db.get(listKey(LIST)), activeCount });
};

describe('addItem', () => {
  it('adds an item, with who added it and when', async () => {
    expect(await add(MILK, ' Milk ')).toEqual({
      id: MILK,
      created: { at: NOW - 1000, by: 'ann' },
      name: { value: 'Milk', stamp: { at: NOW - 1000, by: 'ann' } },
      quantity: null,
      note: null,
      starred: null,
      checked: null,
      photo: null,
      addedByName: 'Ann',
      checkedByName: null,
    });
    expect(await listItems(db, 'bob', LIST)).toHaveLength(1);
    expect(counts()).toEqual([1, 0]);
  });

  it('can be sent twice, by a phone that did not hear the first one arrive', async () => {
    await add();
    await edit({ name: 'Oat milk' }, 'bob');
    setCounts(500);

    expect(await add()).toMatchObject({ name: { value: 'Oat milk' } });
    expect(counts()).toEqual([500, 0]);
  });

  it('keeps both of two items with the same name', async () => {
    await add();
    await add(id(2), 'Milk', 'bob');

    expect(await listItems(db, 'ann', LIST)).toHaveLength(2);
    expect(counts()).toEqual([2, 0]);
  });

  it.each([
    [{ name: ' ' }, 'ITEM_NAME_REQUIRED'],
    [{ name: 'a'.repeat(201) }, 'ITEM_NAME_TOO_LONG'],
    [{ id: 'a#b' }, 'ITEM_ID_INVALID'],
    [{ at: Number.NaN }, 'TIME_INVALID'],
    [{ listId: 'a#b' }, 'LIST_NOT_FOUND'],
  ])('refuses %j', async (bad, code) => {
    await expect(
      addItem(db, 'ann', { listId: LIST, id: MILK, name: 'Milk', at: NOW, ...bad }),
    ).rejects.toThrow(code);
    expect(row()).toBeUndefined();
    expect(counts()).toEqual([0, 0]);
  });

  it("does not touch someone else's item with that id", async () => {
    await add();

    await expect(add(MILK, 'Eggs', 'bob')).rejects.toThrow('ITEM_ID_INVALID');
    expect(await listItems(db, 'ann', LIST)).toMatchObject([{ name: { value: 'Milk' } }]);
  });

  it('does not bring back an item that has been deleted', async () => {
    await add();
    await remove();

    await expect(add()).rejects.toThrow('ITEM_DELETED');
    expect(counts()).toEqual([0, 0]);
  });

  it('allows 500 active items, and no more', async () => {
    setCounts(499);
    await add();

    await expect(add(id(2))).rejects.toThrow('TOO_MANY_ITEMS');
    expect(row(id(2))).toBeUndefined();
    expect(counts()).toEqual([500, 0]);
  });

  it('is refused while the list is being deleted', async () => {
    db.rows.delete(`LIST#${LIST} META`);

    await expect(add()).rejects.toThrow('LIST_NOT_FOUND');
    expect(row()).toBeUndefined();
    expect(db.get(listKey(LIST))).toBeUndefined();
  });

  it('does not believe a phone whose clock is ahead', async () => {
    expect(await add(MILK, 'Milk', 'ann', NOW + HOUR)).toMatchObject({ created: { at: NOW } });
  });
});

describe('editItem', () => {
  beforeEach(() => add());

  it('changes the name, quantity and note', async () => {
    expect(await edit({ name: ' Oat milk ', quantity: ' 2 ', note: 'x' }, 'bob')).toMatchObject({
      name: { value: 'Oat milk', stamp: { at: NOW - 500, by: 'bob' } },
      quantity: { value: '2' },
      note: { value: 'x' },
      created: { by: 'ann' },
    });
  });

  it('can empty the quantity and note', async () => {
    await edit({ quantity: '2', note: 'x' });

    expect(await edit({ quantity: '', note: '' }, 'ann', NOW - 400)).toMatchObject({
      quantity: { value: '' },
      note: { value: '' },
    });
  });

  it('keeps the newest edit of each field, whichever arrives first', async () => {
    await edit({ name: 'Newer' }, 'ann', NOW - 100);
    await edit({ name: 'Older', note: 'Kept' }, 'bob', NOW - 200);

    expect(await listItems(db, 'ann', LIST)).toMatchObject([
      { name: { value: 'Newer' }, note: { value: 'Kept' } },
    ]);
  });

  it('leaves alone what is null or not an item field', async () => {
    const before = row();

    await edit({ name: null, photo: 'someone-elses', deleted: true });
    expect(row()).toEqual(before);
  });

  it.each([
    [{ name: '' }, 'ITEM_NAME_REQUIRED'],
    [{ name: 'a'.repeat(201) }, 'ITEM_NAME_TOO_LONG'],
    [{ quantity: 'a'.repeat(101) }, 'ITEM_QUANTITY_TOO_LONG'],
    [{ note: 'a'.repeat(2001) }, 'ITEM_NOTE_TOO_LONG'],
  ])('refuses %#', async (changes, code) => {
    const before = row();

    await expect(edit({ starred: true, ...changes })).rejects.toThrow(code);
    expect(row()).toEqual(before);
  });

  it('does not believe a phone whose clock is ahead', async () => {
    expect(await edit({ name: 'x' }, 'ann', NOW + HOUR)).toMatchObject({
      name: { stamp: { at: NOW } },
    });
  });

  it('never creates an item', async () => {
    await expect(edit({ name: 'x' }, 'ann', NOW, id(9))).rejects.toThrow('ITEM_DELETED');
    expect(row(id(9))).toBeUndefined();
    await expect(edit({ name: 'x' }, 'ann', NOW, 'a#b')).rejects.toThrow('ITEM_DELETED');
  });

  it('loses to a delete, however late the edit was', async () => {
    await remove();

    await expect(edit({ name: 'x' }, 'bob', NOW)).rejects.toThrow('ITEM_DELETED');
    expect(await listItems(db, 'ann', LIST)).toEqual([]);
  });

  describe('checking', () => {
    it('records who checked it, and sets it to go 48 hours later', async () => {
      expect(await edit({ checked: true }, 'bob')).toMatchObject({
        checked: { value: true, stamp: { by: 'bob' } },
        checkedByName: 'Bob',
        addedByName: 'Ann',
      });
      expect(row()?.expiresAt).toBe((NOW + 48 * HOUR) / 1000);
      expect(counts()).toEqual([0, 0]);
    });

    it('allows the whole 48 hours, however long ago the phone says it was', async () => {
      await edit({ checked: true }, 'ann', NOW - 500);
      vi.setSystemTime(NOW + HOUR);
      await edit({ note: 'x' });
      await edit({ checked: true }, 'ann', NOW - 500);
      expect(row()?.expiresAt).toBe((NOW + 48 * HOUR) / 1000);

      await add(id(2), 'Eggs', 'ann', 1);
      await edit({ checked: true }, 'ann', 2, id(2));
      expect(row(id(2))?.expiresAt).toBe((NOW + 49 * HOUR) / 1000);
    });

    it('hides it after 48 hours, even before DynamoDB deletes it', async () => {
      await edit({ checked: true });
      vi.setSystemTime(NOW + 48 * HOUR - 1000);
      expect(await listItems(db, 'ann', LIST)).toHaveLength(1);

      vi.setSystemTime(NOW + 48 * HOUR);
      expect(await listItems(db, 'ann', LIST)).toEqual([]);
      await expect(edit({ checked: false }, 'ann', NOW + HOUR)).rejects.toThrow('ITEM_DELETED');
      expect(counts()).toEqual([0, 0]);
    });

    it('can be undone, which keeps the item', async () => {
      await edit({ checked: true });

      expect(await edit({ checked: false }, 'bob', NOW - 400)).toMatchObject({
        checked: { value: false },
        checkedByName: null,
      });
      expect(row()).not.toHaveProperty('expiresAt');
      expect(counts()).toEqual([1, 0]);
    });

    it('stays checked, and due to go, when edited', async () => {
      await edit({ checked: true });
      const due = row()?.expiresAt;
      await edit({ name: 'x' }, 'bob', NOW);

      expect(row()).toMatchObject({ expiresAt: due });
      expect(counts()).toEqual([0, 0]);
    });

    it('counts once, however often it is sent', async () => {
      await edit({ checked: true });
      await edit({ checked: true });
      await edit({ checked: true }, 'bob', NOW);

      expect(counts()).toEqual([0, 0]);
    });

    it('cannot be undone past 500 active items', async () => {
      await edit({ checked: true });
      setCounts(500);

      await expect(edit({ checked: false }, 'ann', NOW)).rejects.toThrow('TOO_MANY_ITEMS');
      expect(row()).toHaveProperty('expiresAt');
    });

    it('works on a full list', async () => {
      setCounts(500);
      await edit({ checked: true });

      expect(counts()).toEqual([499, 0]);
    });
  });

  describe('starring', () => {
    it('counts starred items that are not checked off', async () => {
      await edit({ starred: true }, 'bob');
      expect(counts()).toEqual([1, 1]);
      await edit({ checked: true });
      expect(counts()).toEqual([0, 0]);
      await edit({ checked: false }, 'ann', NOW - 400);
      expect(counts()).toEqual([1, 1]);
      await edit({ starred: false }, 'ann', NOW - 300);
      expect(counts()).toEqual([1, 0]);
    });
  });

  it('is done again if someone else changed the item meanwhile', async () => {
    let meddled = false;
    db.fail = (command) => {
      if (!meddled && command instanceof PutCommand) {
        meddled = true;
        const now = row();
        db.put({
          ...now,
          version: 99,
          fields: {
            ...(now?.fields as object),
            note: { value: 'Theirs', stamp: { at: 1, by: 'bob' } },
          },
        });
      }
      return false;
    };

    expect(await edit({ name: 'Mine' })).toMatchObject({
      name: { value: 'Mine' },
      note: { value: 'Theirs' },
    });
  });

  it.each(['TransactionConflictException', 'TransactionCanceledException'])(
    'is done again if DynamoDB is busy with the same rows (%s)',
    async (name) => {
      let times = 0;
      db.fail = (command) => {
        const writes = command instanceof PutCommand || command instanceof TransactWriteCommand;
        if (writes && times++ < 2)
          throw Object.assign(new Error(name), {
            name,
            CancellationReasons: [{ Code: 'None' }, { Code: 'TransactionConflict' }],
          });
        return false;
      };

      expect(await edit({ checked: true })).toMatchObject({ checked: { value: true } });
      expect(counts()).toEqual([0, 0]);
    },
  );

  it('gives up if it is busy for too long', async () => {
    db.fail = (command) => {
      if (command instanceof PutCommand)
        throw Object.assign(new Error('busy'), { name: 'TransactionConflictException' });
      return false;
    };

    await expect(edit({ name: 'x' })).rejects.toThrow('busy');
  });

  it('fails if the database does', async () => {
    db.fail = (command) => command instanceof TransactWriteCommand;

    await expect(edit({ checked: true })).rejects.toThrow('DynamoDB is down');
  });
});

describe('deleteItem', () => {
  beforeEach(() => add());

  it('leaves only a marker, for 30 days, so it cannot come back', async () => {
    await edit({ starred: true, note: 'private' });

    expect(await remove(MILK, 'bob')).toBe(MILK);
    expect(row()).toEqual({
      ...itemKey(LIST, MILK),
      created: { at: NOW - 1000, by: 'ann' },
      deleted: true,
      fields: {},
      version: 3,
      expiresAt: NOW / 1000 + 30 * 24 * 60 * 60,
    });
    expect(await listItems(db, 'ann', LIST)).toEqual([]);
    expect(counts()).toEqual([0, 0]);
  });

  it('does not count a checked item twice', async () => {
    await edit({ checked: true });
    await remove();

    expect(counts()).toEqual([0, 0]);
  });

  it('can be sent twice, or for an item that has expired', async () => {
    await remove();
    const marker = row();

    expect(await remove()).toBe(MILK);
    expect(await remove(id(9))).toBe(id(9));
    expect(await remove('a#b')).toBe('a#b');
    expect(row()).toEqual(marker);
    expect(row(id(9))).toBeUndefined();
    expect(counts()).toEqual([0, 0]);
  });
});

describe('clearChecked', () => {
  it('deletes checked items, and only those', async () => {
    for (let n = 1; n <= 60; n++) {
      await add(id(n));
      if (n > 1) await edit({ checked: true }, 'ann', NOW, id(n));
    }
    const all = Array.from({ length: 60 }, (_, i) => id(i + 1));

    expect((await clear([...all, id(5)], 'bob')).sort()).toEqual(all.slice(1));
    expect((await listItems(db, 'ann', LIST)).map((item) => item.id)).toEqual([id(1)]);
    expect(row(id(2))).toMatchObject({ deleted: true, fields: {} });
    expect(counts()).toEqual([1, 0]);
  });

  it('spares one checked off after the person last saw the list', async () => {
    for (const n of [1, 2]) {
      await add(id(n));
      await edit({ checked: true }, 'bob', NOW, id(n));
    }
    await clear([id(1)]);

    expect((await listItems(db, 'ann', LIST)).map((item) => item.id)).toEqual([id(2)]);
  });

  it('takes up to 500 at once', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => id(i));

    await expect(clear(ids)).rejects.toThrow('TOO_MANY_ITEMS');
    expect(await clear(ids.slice(1))).toHaveLength(500);
  });

  it('says that items already gone are gone', async () => {
    await add();
    await remove();

    expect(await clear([MILK, id(9)])).toEqual([MILK, id(9)]);
  });
});

describe('listItems', () => {
  it('says "former member" (null) for someone whose account has gone', async () => {
    await add(MILK, 'Milk', 'bob');
    await edit({ checked: true }, 'bob');
    db.rows.delete('USER#bob PROFILE');

    expect(await listItems(db, 'ann', LIST)).toMatchObject([
      { created: { by: 'bob' }, addedByName: null, checkedByName: null },
    ]);
  });

  it('reads every page, asking for each name once', async () => {
    for (let n = 1; n <= 8; n++) await add(id(n));
    let asked = 0;
    db.fail = (command) => {
      const keys = (command as BatchGetCommand).input.RequestItems?.table?.Keys;
      asked += keys?.length ?? 0;
      return false;
    };

    expect(await listItems(db, 'ann', LIST)).toHaveLength(8);
    expect(asked).toBe(1);
  });

  it('is empty for a new list', async () => {
    expect(await listItems(db, 'ann', LIST)).toEqual([]);
  });

  it('goes with the list', async () => {
    await add();
    await deleteList(db, 'ann', LIST);

    await expect(listItems(db, 'ann', LIST)).rejects.toThrow('LIST_NOT_FOUND');
  });
});

it.each([
  ['addItem', () => add(id(2), 'x', 'cat')],
  ['editItem', () => edit({ name: 'x' }, 'cat')],
  ['editItem, checking', () => edit({ checked: true }, 'cat')],
  ['editItem, starring', () => edit({ starred: true }, 'cat')],
  ['editItem, with nothing to change', () => edit({}, 'cat')],
  ['deleteItem', () => remove(MILK, 'cat')],
  ['clearChecked', () => clear([MILK], 'cat')],
  ['listItems', () => listItems(db, 'cat', LIST)],
])('%s is only for members, and tells others nothing', async (_, attempt) => {
  await add();
  const before = structuredClone([...db.rows]);
  const read: unknown[] = [];
  db.fail = (command) => {
    if (command instanceof GetCommand) read.push(command.input.Key?.sk);
    return false;
  };

  await expect(attempt()).rejects.toThrow('LIST_NOT_FOUND');
  expect([...db.rows]).toEqual(before);
  expect(read).toEqual(['MEMBER#cat']);
});
