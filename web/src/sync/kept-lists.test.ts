import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeItems } from '../items/fake-items';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import type { List, ListsClient } from '../lists/lists';
import { fakePhotos } from '../photos/fake-photos';
import { openStore, type Store } from '../store/store';
import { keptLists } from './kept-lists';
import { createSync, type Sync } from './sync';

const COSTCO: List = { ...GROCERIES, id: 'costco', name: 'Costco' };
const L1 = GROCERIES.id;

let store: Store;
let sync: Sync;
beforeEach(() => {
  store = openStore('u1');
});
afterEach(async () => {
  sync.stop();
  await store.erase();
});
const start = (parts: Partial<ListsClient> = {}) => {
  const lists = fakeLists(parts);
  sync = createSync({ photos: fakePhotos(), store, lists, items: fakeItems() });
  return keptLists({ store, sync, lists });
};
const failed = () => Promise.reject(new Error('failed'));
const names = async () => (await store.lists()).map(({ name }) => name);

describe("the person's lists", () => {
  it('are kept when they load', async () => {
    expect(await start().load()).toEqual([GROCERIES]);
    expect(await names()).toEqual(['Groceries']);
  });

  it('are those kept when they cannot be loaded', async () => {
    await store.saveLists([COSTCO]);

    expect(await start({ load: failed }).load()).toEqual([COSTCO]);
  });

  it('cannot be had if none are kept either', async () => {
    await expect(start({ load: failed }).load()).rejects.toMatchObject({ code: 'OFFLINE' });
  });

  it('are kept as they are changed', async () => {
    await store.saveLists([GROCERIES]);
    const lists = start();

    expect((await lists.rename(L1, 'Party')).name).toBe('Party');
    expect(await names()).toEqual(['Party']);
    await lists.setIcon(L1, '📦');
    expect((await store.lists())[0]?.icon).toBe('📦');
    await lists.setTheme(L1, 'pink');
    expect((await store.lists())[0]?.theme).toBe('pink');
    await lists.setMuted(L1, true);
    expect((await store.lists())[0]?.muted).toBe(true);
    await lists.transfer(L1, 'u2');
    expect((await store.lists())[0]?.role).toBe('member');
    await lists.create({ id: 'new', name: 'New', icon: '🛒', theme: null });
    expect(await names()).toEqual(['Groceries', 'New']);
  });

  it.each(['remove', 'leave'] as const)('are gone once they %s one', async (what) => {
    await store.saveLists([GROCERIES, COSTCO]);
    await start()[what](L1);

    expect(await names()).toEqual(['Costco']);
  });

  it('are not changed when that fails', async () => {
    await store.saveLists([GROCERIES]);
    const lists = start({ remove: failed, rename: failed });

    await expect(lists.remove(L1)).rejects.toThrow();
    await expect(lists.rename(L1, 'Party')).rejects.toThrow();
    expect(await names()).toEqual(['Groceries']);
  });

  it('can have people taken off', async () => {
    const removeMember = vi.fn(() => Promise.resolve());
    await start({ removeMember }).removeMember(L1, 'u2');

    expect(removeMember).toHaveBeenCalledExactlyOnceWith(L1, 'u2');
  });
});
