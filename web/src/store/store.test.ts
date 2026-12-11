import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeItem } from '../items/fake-items';
import { GROCERIES } from '../lists/fake-lists';
import { openStore, type Store } from './store';

const COSTCO = { ...GROCERIES, id: 'costco', name: 'Costco', members: [] };
const [EGGS, MILK] = [fakeItem('Eggs'), fakeItem('Milk')];
const L1 = GROCERIES.id;

let store: Store;
beforeEach(() => {
  store = openStore('u1');
});
afterEach(() => store.erase());

const names = async () => (await store.lists()).map(({ name }) => name);
const itemNames = async (listId = L1) =>
  (await store.items(listId)).map(({ name }) => name?.value).sort();
const add = (listId: string, itemId: string) =>
  store.queue({ kind: 'add', listId, itemId, name: 'Eggs', at: 1 });
const queued = async () =>
  (await store.changes()).map((change) => ('itemId' in change ? change.itemId : ''));
const photo = (listId: string, itemId: string) => ({ itemId, listId, photo: new Blob(['photo']) });

describe('lists', () => {
  it('are empty at first', async () => {
    expect(await store.lists()).toEqual([]);
  });

  it('keep their members, and the order they came in', async () => {
    await store.saveLists([GROCERIES, COSTCO]);
    expect(await store.lists()).toEqual([GROCERIES, COSTCO]);
    await store.saveLists([COSTCO, { ...GROCERIES, members: GROCERIES.members.slice(0, 1) }]);

    expect(await names()).toEqual(['Costco', 'Groceries']);
    expect((await store.lists())[1]?.members).toEqual(GROCERIES.members.slice(0, 1));
  });

  it('can be saved one at a time, keeping their place', async () => {
    await store.saveLists([GROCERIES, COSTCO]);
    await store.saveList({ ...GROCERIES, name: 'Party' });
    await store.saveList({ ...COSTCO, id: 'new', name: 'New' });

    expect(await names()).toEqual(['Party', 'Costco', 'New']);
  });

  it('take everything to do with them when they go', async () => {
    await store.saveLists([GROCERIES, COSTCO]);
    for (const { id } of [GROCERIES, COSTCO]) {
      await store.saveItems(id, [EGGS]);
      await add(id, 'eggs');
      await store.savePhoto(photo(id, `${id}-eggs`));
    }
    await store.saveLists([COSTCO]);

    expect(await names()).toEqual(['Costco']);
    expect(await store.items(L1)).toEqual([]);
    expect(await store.items('costco')).toHaveLength(1);
    expect((await store.changes()).map(({ listId }) => listId)).toEqual(['costco']);
    expect((await store.photos()).map(({ listId }) => listId)).toEqual(['costco']);
  });

  it('can be dropped one at a time', async () => {
    await store.saveLists([GROCERIES, COSTCO]);
    await store.saveItems(L1, [EGGS]);
    await add(L1, 'eggs');
    await store.forgetList(L1);

    expect(await names()).toEqual(['Costco']);
    expect(await store.items(L1)).toEqual([]);
    expect(await store.changes()).toEqual([]);
  });

  it('keep changes to a list the API has not heard of yet', async () => {
    await store.saveLists([GROCERIES]);
    await add('made-offline', 'eggs');
    await store.saveLists([GROCERIES]);

    expect(await store.changes()).toHaveLength(1);
  });

  it('keep one made since the others were asked for', async () => {
    await store.saveLists([GROCERIES]);
    await store.saveList(COSTCO);
    await store.saveLists([], [GROCERIES.id]);

    expect(await names()).toEqual(['Costco']);
  });
});

describe('items', () => {
  beforeEach(() => store.saveLists([GROCERIES, COSTCO]));

  it('are replaced all together', async () => {
    await store.saveItems(L1, [EGGS, MILK]);
    expect(await itemNames()).toEqual(['Eggs', 'Milk']);
    await store.saveItems(L1, [MILK]);

    expect(await store.items(L1)).toEqual([MILK]);
  });

  it('belong to one list', async () => {
    await store.saveItems(L1, [EGGS]);
    await store.saveItems('costco', [EGGS, MILK]);

    expect(await itemNames()).toEqual(['Eggs']);
    expect(await itemNames('costco')).toEqual(['Eggs', 'Milk']);
  });

  it('are not kept for a list that has gone', async () => {
    await store.forgetList(L1);
    await store.saveItems(L1, [EGGS]);

    expect(await store.items(L1)).toEqual([]);
  });
});

describe('a list that is open', () => {
  it('is nothing until it is saved', async () => {
    expect(await store.open(L1)).toBeUndefined();
  });

  it('has no items until some have loaded, which may be none', async () => {
    await store.saveLists([GROCERIES]);
    expect(await store.open(L1)).toEqual({ list: GROCERIES, items: undefined, changes: [] });
    await store.saveItems(L1, []);
    await store.saveLists([GROCERIES]);

    expect(await store.open(L1)).toEqual({ list: GROCERIES, items: [], changes: [] });
  });

  it('has what is on it, and what is waiting to be sent', async () => {
    await store.saveLists([GROCERIES, COSTCO]);
    await store.saveItems(L1, [EGGS]);
    await store.saveItems('costco', [MILK]);
    await add(L1, 'a');
    await add('costco', 'b');

    const open = await store.open(L1);
    expect(open?.items).toEqual([EGGS]);
    expect(open?.changes.map(({ listId }) => listId)).toEqual([L1]);
  });
});

describe('everything at once', () => {
  it('has every list, with what is on each and what is waiting', async () => {
    await store.saveLists([GROCERIES, COSTCO]);
    await store.saveItems('costco', [MILK]);
    await add('costco', 'b');

    expect(await store.all()).toEqual([
      { list: GROCERIES, items: undefined, changes: [] },
      { list: COSTCO, items: [MILK], changes: [expect.objectContaining({ itemId: 'b' })] },
    ]);
  });
});

describe('changes waiting to be sent', () => {
  it('stay in the order they were made', async () => {
    for (const id of ['a', 'b', 'c']) await add(L1, id);

    expect(await queued()).toEqual(['a', 'b', 'c']);
  });

  it('are done with one at a time', async () => {
    for (const id of ['a', 'b']) await add(L1, id);
    const [first] = await store.changes();
    await store.sent(first?.seq ?? 0);

    expect(await queued()).toEqual(['b']);
  });

  it('leave what the API made of them', async () => {
    await store.saveLists([GROCERIES]);
    await store.saveItems(L1, [EGGS, MILK]);
    await add(L1, EGGS.id);
    const [first] = await store.changes();
    await store.sent(first?.seq ?? 0, { saved: { ...EGGS, addedByName: 'Mo' }, gone: [MILK.id] });

    expect(await store.items(L1)).toEqual([{ ...EGGS, addedByName: 'Mo' }]);
    expect(await queued()).toEqual([]);
  });

  it('take what else was waiting to be sent about items that are gone', async () => {
    await store.saveLists([GROCERIES]);
    for (const itemId of [EGGS.id, MILK.id]) {
      await add(L1, itemId);
      await store.savePhoto(photo(L1, itemId));
    }
    await store.queue({ kind: 'remove', listId: L1, itemId: 'id-Bread' });
    await store.queue({ kind: 'clear', listId: L1, itemIds: [EGGS.id, MILK.id] });
    const remove = (await store.changes()).find(({ kind }) => kind === 'remove');
    await store.sent(remove?.seq ?? 0, { gone: [MILK.id] });

    expect((await store.photos()).map(({ itemId }) => itemId)).toEqual([EGGS.id]);
    expect(await queued()).toEqual([EGGS.id, '']);
  });

  it('leave nothing on a list that has gone meanwhile', async () => {
    await store.saveLists([GROCERIES]);
    await add(L1, EGGS.id);
    const [first] = await store.changes();
    await store.forgetList(L1);
    await store.sent(first?.seq ?? 0, { saved: EGGS });

    expect(await store.items(L1)).toEqual([]);
  });

  it('never share a number, even after the last one is sent', async () => {
    await add(L1, 'a');
    const [first] = await store.changes();
    await store.sent(first?.seq ?? 0);
    await add(L1, 'b');
    const [second] = await store.changes();

    expect(second?.seq).not.toBe(first?.seq);
  });
});

describe('photos waiting to be sent', () => {
  it('are one to an item', async () => {
    await store.savePhoto(photo(L1, 'eggs'));
    await store.savePhoto(photo(L1, 'eggs'));
    await store.savePhoto(photo(L1, 'milk'));
    await store.forgetPhoto('milk');

    const photos = await store.photos();
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatchObject({ listId: L1, itemId: 'eggs' });
    expect(photos[0]?.photo).toBeDefined();
  });
});

describe('the store', () => {
  it('is still there the next time the app opens', async () => {
    await store.saveLists([GROCERIES]);
    store.close();
    store = openStore('u1');

    expect(await names()).toEqual(['Groceries']);
  });

  it('is not shared with anyone else who signs in on this phone', async () => {
    await store.saveLists([GROCERIES]);
    const theirs = openStore('u2');

    expect(await theirs.lists()).toEqual([]);
    await theirs.erase();
  });

  it('can be erased', async () => {
    await store.saveLists([GROCERIES]);
    await store.erase();
    store = openStore('u1');

    expect(await store.lists()).toEqual([]);
  });

  it('says what is in it, again each time that changes', async () => {
    const seen: string[][] = [];
    const stop = store.watch(names, (now) => seen.push(now));
    const until = (count: number) => expect.poll(() => seen.length).toBe(count);
    await until(1);
    await store.saveLists([GROCERIES]);
    await until(2);
    await store.saveLists([GROCERIES, COSTCO]);
    await until(3);
    stop();
    await store.saveLists([]);

    expect(seen).toEqual([[], ['Groceries'], ['Groceries', 'Costco']]);
  });
});
