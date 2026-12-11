import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeItem, fakeItems } from '../items/fake-items';
import type { Item, ItemsClient } from '../items/items';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import type { List, ListsClient } from '../lists/lists';
import { fakePhotos } from '../photos/fake-photos';
import type { PhotosClient } from '../photos/photos';
import { openStore, type Change, type Store } from '../store/store';
import { createSync, type Refused, type Sync } from './sync';

const L1 = GROCERIES.id;
const COSTCO: List = { ...GROCERIES, id: 'costco', name: 'Costco' };
const EGGS = fakeItem('Eggs');

let store: Store;
let sync: Sync;
let refused: Refused[];
beforeEach(() => {
  // Only these, so that the pretend IndexedDB goes on working.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  store = openStore('u1');
  refused = [];
});
afterEach(async () => {
  sync.stop();
  vi.useRealTimers();
  await store.erase();
});

/** Someone whose phone already has Groceries, with eggs on it. */
const start = async (
  parts: Partial<ItemsClient> = {},
  listParts: Partial<ListsClient> = {},
  items: Item[] = [EGGS],
  photos: PhotosClient = fakePhotos(),
) => {
  await store.saveLists([GROCERIES]);
  await store.saveItems(L1, items);
  const client = fakeItems(items, parts);
  const lists = fakeLists(listParts);
  sync = createSync({ store, lists, items: client, photos });
  sync.onRefused((each) => refused.push(each));
  return { client, lists };
};
const fails = (code: string) => () => Promise.reject(new ApiProblem(code));
/** Lets everything that can happen now happen. */
const settle = async () => {
  for (let i = 0; i < 100; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
const later = async (ms: number) => {
  await settle();
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
};
const add: Change = { kind: 'add', listId: L1, itemId: 'milk', name: 'Milk', at: 5 };
const edit: Change = {
  kind: 'edit',
  listId: L1,
  itemId: EGGS.id,
  changes: { starred: true },
  at: 9,
};
const remove: Change = { kind: 'remove', listId: L1, itemId: EGGS.id };
const clear: Change = { kind: 'clear', listId: L1, itemIds: [EGGS.id, 'id-Ham'] };
const waiting = async () => (await store.changes()).map(({ kind }) => kind);
const names = async (listId = L1) =>
  (await store.items(listId)).map(({ name }) => name?.value).sort();

describe('a change made here', () => {
  it('is sent, and kept as the API answers', async () => {
    const { client } = await start();
    await sync.change(add);
    await sync.change(edit);
    await settle();

    expect(client.add).toHaveBeenCalledExactlyOnceWith(L1, { id: 'milk', name: 'Milk', at: 5 });
    expect(client.edit).toHaveBeenCalledExactlyOnceWith(L1, EGGS.id, { starred: true }, 9);
    expect(await names()).toEqual(['Eggs', 'Milk']);
    const eggs = (await store.items(L1)).find(({ id }) => id === EGGS.id);
    expect(eggs?.starred?.value).toBe(true);
    expect(await waiting()).toEqual([]);
  });

  it('takes away what was deleted', async () => {
    const { client } = await start();
    await sync.change(remove);
    await settle();

    expect(client.remove).toHaveBeenCalledExactlyOnceWith(L1, EGGS.id);
    expect(await names()).toEqual([]);
    expect(await waiting()).toEqual([]);
  });

  it('takes away only the items the API cleared', async () => {
    const { client } = await start({ clearChecked: vi.fn(() => Promise.resolve([EGGS.id])) }, {}, [
      EGGS,
      fakeItem('Ham'),
    ]);
    await sync.change(clear);
    await settle();

    expect(client.clearChecked).toHaveBeenCalledExactlyOnceWith(L1, [EGGS.id, 'id-Ham']);
    expect(await names()).toEqual(['Ham']);
  });

  it('is kept until it is sent, even if the app is closed', async () => {
    await start({ add: fails('OFFLINE') });
    await sync.change(add);
    await settle();
    sync.stop();
    expect(await waiting()).toEqual(['add']);

    const { client } = await start();
    sync.wake();
    await settle();
    expect(client.add).toHaveBeenCalledOnce();
    expect(await waiting()).toEqual([]);
  });
});

describe('a photo', () => {
  const put: Change = {
    kind: 'photo',
    listId: L1,
    itemId: EGGS.id,
    photo: new TextEncoder().encode('a photo').buffer,
    at: 9,
  };
  const stamp = { at: 9, by: 'u1' };
  const startWith = async (parts: Partial<PhotosClient> = {}, items: Partial<ItemsClient> = {}) => {
    const photos = fakePhotos({
      set: vi.fn<PhotosClient['set']>((_, __, value) =>
        Promise.resolve({ ...EGGS, photo: { value, stamp } }),
      ),
      ...parts,
    });
    return { photos, ...(await start(items, {}, [EGGS], photos)) };
  };
  const photoOnEggs = async () => (await store.items(L1))[0]?.photo?.value;

  it('is uploaded, and then put on its item', async () => {
    const { photos } = await startWith();
    await sync.change(put);
    await settle();

    expect(photos.upload).toHaveBeenCalledExactlyOnceWith(L1, expect.any(Blob));
    const sent = vi.mocked(photos.upload).mock.calls[0]?.[1];
    expect(await sent?.text()).toBe('a photo');
    expect(photos.set).toHaveBeenCalledExactlyOnceWith(L1, EGGS.id, 'p1', 9);
    expect(await photoOnEggs()).toBe('p1');
    expect(await waiting()).toEqual([]);
  });

  it('is taken off without uploading anything', async () => {
    const { photos } = await startWith();
    await sync.change({ ...put, photo: null });
    await settle();

    expect(photos.upload).not.toHaveBeenCalled();
    expect(photos.set).toHaveBeenCalledExactlyOnceWith(L1, EGGS.id, null, 9);
  });

  it('taken with no signal is kept, and uploaded once there is one', async () => {
    const upload = vi.fn<PhotosClient['upload']>(fails('OFFLINE'));
    const { photos } = await startWith({ upload });
    await sync.change(put);
    await settle();
    expect(await waiting()).toEqual(['photo']);

    upload.mockResolvedValue('p2');
    sync.wake();
    await settle();
    expect(photos.set).toHaveBeenCalledExactlyOnceWith(L1, EGGS.id, 'p2', 9);
    expect(await waiting()).toEqual([]);
  });

  it('waits for everything quicker to be sent', async () => {
    const sent: string[] = [];
    const note = (what: string) => () => {
      sent.push(what);
      return Promise.resolve(EGGS);
    };
    let signal = false;
    const upload = () => {
      if (!signal) return Promise.reject(new ApiProblem('OFFLINE'));
      sent.push('photo');
      return Promise.resolve('p1');
    };
    const whenSignal = (what: string) => () =>
      signal ? note(what)() : Promise.reject(new ApiProblem('OFFLINE'));
    await startWith({ upload }, { add: whenSignal('add'), edit: whenSignal('edit') });
    for (const change of [add, put, edit]) await sync.change(change);
    await settle();

    signal = true;
    sync.wake();
    await settle();
    expect(sent).toEqual(['add', 'edit', 'photo']);
  });

  it('has longer to be sent than anything else', async () => {
    let finish: (id: string) => void = () => undefined;
    const upload = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    await startWith({ upload });
    await sync.change(put);
    await later(100_000);
    expect(upload).toHaveBeenCalledOnce();
    expect(sync.status()).toBe('syncing');

    finish('p1');
    await settle();
    expect(await waiting()).toEqual([]);
  });

  it('that replaces one still being uploaded is the one that is kept', async () => {
    let finish: (id: string) => void = () => undefined;
    const upload = vi
      .fn<PhotosClient['upload']>()
      .mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
      .mockResolvedValue('p2');
    await startWith({ upload });
    await sync.change(put);
    await settle();
    await sync.change({ ...put, at: 10 });
    finish('p1');
    await settle();

    expect(await photoOnEggs()).toBe('p2');
    expect(await waiting()).toEqual([]);
  });
});

describe('changes made with no signal', () => {
  it('are sent in order when there is a signal', async () => {
    const sent: string[] = [];
    let signal = false;
    const ifSignal = (what: string) => () => {
      if (!signal) return Promise.reject(new ApiProblem('OFFLINE'));
      sent.push(what);
      return Promise.resolve(EGGS);
    };
    await start({
      add: ifSignal('add'),
      edit: ifSignal('edit'),
      remove: () => ifSignal('remove')().then(() => undefined),
    });
    for (const change of [add, edit, remove]) await sync.change(change);
    await settle();
    expect(await waiting()).toEqual(['add', 'edit', 'remove']);

    signal = true;
    sync.wake();
    await settle();
    expect(sent).toEqual(['add', 'edit', 'remove']);
    expect(await waiting()).toEqual([]);
  });

  it('are tried again by themselves, less and less often', async () => {
    const { client } = await start({ add: vi.fn(fails('OFFLINE')) });
    const tries = () => vi.mocked(client.add).mock.calls.length;
    await sync.change(add);
    await settle();
    expect(tries()).toBe(1);
    await later(4_999);
    expect(tries()).toBe(1);
    await later(1);
    expect(tries()).toBe(2);
    await later(5_000);
    expect(tries()).toBe(2);
    await later(5_000);
    expect(tries()).toBe(3);
    for (let i = 0; i < 5; i += 1) await later(60_000);
    const before = tries();
    for (let i = 0; i < 5; i += 1) await later(60_000);
    expect(tries()).toBe(before + 5);
  });

  it('go at once, and soon again, when there may be a signal', async () => {
    const { client } = await start({ add: vi.fn(fails('OFFLINE')) });
    const tries = () => vi.mocked(client.add).mock.calls.length;
    await sync.change(add);
    for (let i = 0; i < 5; i += 1) await later(60_000);
    const before = tries();
    sync.wake();
    await settle();
    expect(tries()).toBe(before + 1);
    await later(5_000);

    expect(tries()).toBe(before + 2);
  });

  it('are not tried after it is stopped', async () => {
    const { client } = await start({ add: vi.fn(fails('OFFLINE')) });
    await sync.change(add);
    await settle();
    sync.stop();
    sync.wake();
    await later(600_000);

    expect(client.add).toHaveBeenCalledOnce();
  });

  it('count as not sent when there is no answer', async () => {
    const { client } = await start({ add: vi.fn(() => new Promise<never>(() => undefined)) });
    await sync.change(add);
    await later(30_000);
    await later(5_000);

    expect(client.add).toHaveBeenCalledTimes(2);
    expect(await waiting()).toEqual(['add']);
  });
});

describe('a change the API refuses', () => {
  it('is undone and reported, and the rest go on', async () => {
    const { client } = await start({ edit: fails('ITEM_DELETED') });
    await sync.change(edit);
    await sync.change(add);
    await settle();

    expect(refused).toEqual([
      { change: expect.objectContaining(edit) as unknown, code: 'ITEM_DELETED' },
    ]);
    expect(client.add).toHaveBeenCalledOnce();
    expect(await names()).toEqual(['Milk']);
    expect(await waiting()).toEqual([]);
  });

  it('takes later changes to an item that could not be added with it', async () => {
    const { client } = await start({ add: fails('TOO_MANY_ITEMS') });
    await store.queue(add);
    await store.queue({ ...edit, itemId: 'milk' });
    await sync.change(edit);
    await settle();

    expect(refused).toEqual([
      { change: expect.objectContaining(add) as unknown, code: 'TOO_MANY_ITEMS' },
    ]);
    expect(client.edit).toHaveBeenCalledExactlyOnceWith(L1, EGGS.id, { starred: true }, 9);
  });

  it('takes the list away from someone who is no longer on it, with all their changes', async () => {
    const { client } = await start({ edit: fails('LIST_NOT_FOUND') });
    await store.queue(edit);
    await sync.change(add);
    await settle();

    expect(await store.lists()).toEqual([]);
    expect(await names()).toEqual([]);
    expect(await waiting()).toEqual([]);
    expect(client.add).not.toHaveBeenCalled();
    expect(refused).toEqual([]);
  });

  it('is kept and tried again however often the API goes wrong', async () => {
    const { client } = await start({ edit: vi.fn(fails('SOMETHING_WENT_WRONG')) });
    await sync.change(edit);
    for (let i = 0; i < 10; i += 1) await later(60_000);

    expect(vi.mocked(client.edit).mock.calls.length).toBeGreaterThan(5);
    expect(refused).toEqual([]);
    expect(await waiting()).toEqual(['edit']);
  });

  it.each([
    'NOT_ALLOWED',
    'ITEM_ID_INVALID',
    'TIME_INVALID',
    'ITEM_NAME_TOO_LONG',
    'NOTE_REQUIRED',
  ])('is dropped when the API refuses it for good (%s)', async (code) => {
    await start({ edit: fails(code) });
    await sync.change(edit);
    await later(60_000);

    expect(refused.map((refusal) => refusal.code)).toEqual([code]);
    expect(await waiting()).toEqual([]);
  });

  it.each(['UNKNOWN', 'Execution timed out.', 'NOT_SIGNED_IN', 'A_CODE_FROM_A_NEWER_API'])(
    'is kept when that says nothing about the change (%s)',
    async (code) => {
      await start({ edit: fails(code) });
      await sync.change(edit);
      for (let i = 0; i < 10; i += 1) await later(60_000);

      expect(refused).toEqual([]);
      expect(await waiting()).toEqual(['edit']);
    },
  );

  it('is reported to nobody who has stopped listening', async () => {
    await start({ edit: fails('ITEM_DELETED') });
    const listener = vi.fn();
    sync.onRefused(listener)();
    await sync.change(edit);
    await settle();

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('refreshing a list', () => {
  it('brings it up to date', async () => {
    await start(
      { load: () => Promise.resolve([fakeItem('Ham')]) },
      { load: () => Promise.resolve([{ ...GROCERIES, name: 'Party' }, COSTCO]) },
    );

    expect(await sync.refresh(L1)).toBe(true);
    expect((await store.lists()).map(({ name }) => name)).toEqual(['Party', 'Costco']);
    expect(await names()).toEqual(['Ham']);
  });

  it('waits until what is waiting has been sent', async () => {
    const { client } = await start({ load: vi.fn(() => Promise.resolve([])) });
    await store.queue(add);
    await sync.refresh(L1);

    const order = (mock: unknown) => vi.mocked(mock as () => void).mock.invocationCallOrder[0] ?? 0;
    expect(order(client.add)).toBeGreaterThan(0);
    expect(order(client.add)).toBeLessThan(order(client.load));
  });

  it('says so when it does not work, and tries again', async () => {
    const load = vi.fn(fails('OFFLINE'));
    const { lists } = await start({}, { load });

    expect(await sync.refresh(L1)).toBe(false);
    vi.mocked(lists.load).mockResolvedValue([{ ...GROCERIES, name: 'Party' }]);
    await later(5_000);
    expect((await store.lists())[0]?.name).toBe('Party');
  });

  it('takes away a list they are no longer on', async () => {
    const { client } = await start({}, { load: () => Promise.resolve([COSTCO]) });

    expect(await sync.refresh(L1)).toBe(true);
    expect((await store.lists()).map(({ name }) => name)).toEqual(['Costco']);
    expect(client.load).not.toHaveBeenCalled();
  });

  it('takes it away when they are taken off it while it loads', async () => {
    await start({ load: fails('LIST_NOT_FOUND') });

    expect(await sync.refresh(L1)).toBe(true);
    expect(await store.lists()).toEqual([]);
  });

  it('never takes away a list made while the lists were loading', async () => {
    let answer: (lists: List[]) => void = () => undefined;
    await start(
      {},
      {
        load: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
    );
    const done = sync.refresh(L1);
    await settle();
    await store.saveList(COSTCO);
    answer([GROCERIES]);
    await done;

    expect((await store.lists()).map(({ name }) => name)).toEqual(['Groceries', 'Costco']);
  });

  it('loads once more, however often it is asked for meanwhile', async () => {
    const { client } = await start();
    await Promise.all([sync.refresh(L1), sync.refresh(L1), sync.refresh(L1)]);

    expect(client.load).toHaveBeenCalledTimes(2);
  });

  it('answers everyone who asked, even when it fails partway', async () => {
    await start({}, { load: fails('OFFLINE') });

    expect(await Promise.all([sync.refresh(L1), sync.refresh(L1)])).toEqual([false, false]);
  });

  it('is over, unsuccessfully, once it is stopped', async () => {
    await start();
    sync.stop();

    expect(await sync.refresh(L1)).toBe(false);
  });
});

describe('refreshing the lists alone', () => {
  it('leaves what is on them', async () => {
    const { client } = await start({}, { load: () => Promise.resolve([COSTCO]) });

    expect(await sync.refresh()).toBe(true);
    expect((await store.lists()).map(({ name }) => name)).toEqual(['Costco']);
    expect(client.load).not.toHaveBeenCalled();
  });
});

describe('being back after a while', () => {
  const HAM = fakeItem('Ham');

  it('brings every list up to date', async () => {
    const load = vi.fn<ItemsClient['load']>((id) => Promise.resolve(id === L1 ? [HAM] : [EGGS]));
    const { lists } = await start(
      { load },
      { load: vi.fn(() => Promise.resolve([GROCERIES, COSTCO])) },
    );
    sync.wake();
    await settle();

    expect(await names()).toEqual(['Ham']);
    expect(await names('costco')).toEqual(['Eggs']);
    expect(load).toHaveBeenCalledTimes(2);
    expect(lists.load).toHaveBeenCalledOnce();
  });

  it('brings the others up to date even if one keeps failing', async () => {
    const load = vi.fn<ItemsClient['load']>((id) =>
      id === L1 ? fails('SOMETHING_WENT_WRONG')() : Promise.resolve([EGGS]),
    );
    await start({ load }, { load: vi.fn(() => Promise.resolve([GROCERIES, COSTCO])) });
    sync.wake();
    for (let i = 0; i < 5; i += 1) await later(60_000);

    expect(await names('costco')).toEqual(['Eggs']);
  });

  it('takes away lists and items that have gone, and changes to them', async () => {
    await start(
      { load: () => Promise.resolve([]), edit: fails('ITEM_DELETED') },
      { load: () => Promise.resolve([GROCERIES]) },
    );
    await store.saveList(COSTCO);
    await store.saveItems('costco', [HAM]);
    await store.queue(edit);
    sync.wake();
    await settle();

    expect((await store.lists()).map(({ name }) => name)).toEqual(['Groceries']);
    expect(await names()).toEqual([]);
    expect(await names('costco')).toEqual([]);
    expect(await waiting()).toEqual([]);
  });

  it('loads first the list that is open', async () => {
    const answers: (() => void)[] = [];
    const load = vi.fn<ItemsClient['load']>(
      () =>
        new Promise((resolve) => {
          answers.push(() => {
            resolve([]);
          });
        }),
    );
    const three = [GROCERIES, COSTCO, { ...COSTCO, id: 'party' }];
    await start({ load }, { load: () => Promise.resolve(three) });
    sync.wake();
    await settle();
    void sync.refresh('party');
    for (let i = 0; i < 3; i += 1) {
      answers[i]?.();
      await settle();
    }

    expect(load.mock.calls.map(([id]) => id)).toEqual([L1, 'party', 'costco']);
  });

  it('goes on from where it failed', async () => {
    const load = vi.fn<ItemsClient['load']>(() => Promise.resolve([]));
    load
      .mockImplementationOnce(() => Promise.resolve([HAM]))
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'));
    await start({ load }, { load: () => Promise.resolve([GROCERIES, COSTCO]) });
    sync.wake();
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    await later(5_000);

    expect(load.mock.calls.map(([id]) => id)).toEqual([L1, 'costco', 'costco']);
  });

  it('is not held up by a list they were taken off meanwhile', async () => {
    const load = vi.fn<ItemsClient['load']>((id) =>
      id === L1 ? Promise.reject(new ApiProblem('LIST_NOT_FOUND')) : Promise.resolve([EGGS]),
    );
    await start({ load }, { load: () => Promise.resolve([GROCERIES, COSTCO]) });
    sync.wake();
    await settle();

    expect((await store.lists()).map(({ name }) => name)).toEqual(['Costco']);
    expect(await names('costco')).toEqual(['Eggs']);
  });
});

describe('how it is going', () => {
  it('is syncing until it has caught up', async () => {
    await start();
    expect(sync.status()).toBe('syncing');
    sync.wake();
    await settle();

    expect(sync.status()).toBe('synced');
  });

  it('is syncing while a change is sent', async () => {
    let answer: (item: Item) => void = () => undefined;
    await start({
      add: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    sync.wake();
    await settle();
    await sync.change(add);
    await settle();
    expect(sync.status()).toBe('syncing');
    answer(fakeItem('Milk'));
    await settle();

    expect(sync.status()).toBe('synced');
  });

  it('is offline from when something fails until it works', async () => {
    let answer: (lists: List[]) => void = () => undefined;
    const load = vi.fn<ListsClient['load']>(fails('OFFLINE'));
    await start({}, { load });
    sync.wake();
    await settle();
    expect(sync.status()).toBe('offline');

    load.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    sync.wake();
    await settle();
    expect(sync.status()).toBe('offline');
    answer([GROCERIES]);
    await settle();
    expect(sync.status()).toBe('synced');
  });

  it('is offline as soon as the phone says there is no signal', async () => {
    await start();
    sync.wake();
    await settle();
    sync.lostSignal();

    expect(sync.status()).toBe('offline');
  });

  it('is told to whoever is listening, when it changes', async () => {
    await start();
    const heard: string[] = [];
    const stop = sync.onStatus(() => heard.push(sync.status()));
    sync.wake();
    await settle();
    sync.lostSignal();
    sync.lostSignal();
    expect(heard).toEqual(['synced', 'offline']);
    stop();
    sync.wake();
    await settle();

    expect(heard).toHaveLength(2);
  });
});
