import { ApiProblem } from '../api/graphql';
import type { ItemsClient } from '../items/items';
import type { ListsClient } from '../lists/lists';
import { jpeg, type PhotosClient } from '../photos/photos';
import type { Answer, Change, QueuedChange, Store } from '../store/store';

/** A change the API said no to. */
export interface Refused {
  change: Change;
  code: string;
}

/** `offline` means that the API cannot be reached, for whatever reason. */
export type SyncStatus = 'syncing' | 'synced' | 'offline';

/** Keeps the phone's store and the API in step. */
export interface Sync {
  /** Queues something done on this phone, to be sent as soon as there is a signal. */
  change: (change: Change) => Promise<void>;
  /**
   * Brings the person's lists, and what is on this one if any, up to date. Gives back whether
   * that worked. If not, it will be tried again.
   */
  refresh: (listId?: string) => Promise<boolean>;
  /**
   * Call when the app opens, or there may be a signal again. Sends what is waiting and brings
   * everything up to date.
   */
  wake: () => void;
  /** Call when the phone says there is no signal. */
  lostSignal: () => void;
  status: () => SyncStatus;
  /** Calls `listener` when the status changes. Gives back a way to stop listening. */
  onStatus: (listener: () => void) => () => void;
  /** Gives back a way to stop listening. */
  onRefused: (listener: (refused: Refused) => void) => () => void;
  stop: () => void;
}

interface SyncOptions {
  store: Store;
  lists: ListsClient;
  items: ItemsClient;
  photos: PhotosClient;
}

const FIRST_WAIT = 5_000;
const LONGEST_WAIT = 60_000;
/** How long the API has to answer. Everything is safe to send again. */
const PATIENCE = 30_000;
/** A photo is far bigger than any other change, so it has longer to arrive. */
const PHOTO_PATIENCE = 120_000;

/**
 * Everything happens in one loop: changes made here are sent in order, then what was asked for is
 * loaded. So what is loaded always has every change sent so far in it.
 */
export function createSync({ store, lists, items, photos }: SyncOptions): Sync {
  const listeners = new Set<(refused: Refused) => void>();
  const statusListeners = new Set<() => void>();
  let status: SyncStatus = 'syncing';
  /** Whether to load which lists there are. */
  let listsWanted = false;
  /** Whether to load what is on all of them, once it is known which they are. */
  let allWanted = false;
  /** The lists to load what is on, and those to do when there is nothing else to. */
  let wanted = new Set<string>();
  const backlog = new Set<string>();
  /** Who is waiting to hear how it went. */
  let waiters: ((worked: boolean) => void)[] = [];
  let running = false;
  let askedAgain = false;
  let stopped = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const become = (next: SyncStatus) => {
    if (status === next) return;
    status = next;
    for (const listener of statusListeners) listener();
  };

  const run = async () => {
    askedAgain = true;
    if (running || stopped) return;
    running = true;
    clearTimeout(retry);
    // Once something has failed, only its working shows that there is a signal.
    if (status !== 'offline') become('syncing');
    let worked = true;
    while ((askedAgain || backlog.size > 0) && worked) {
      askedAgain = false;
      const [loading, telling] = [wanted, waiters];
      [wanted, waiters] = [new Set(), []];
      worked = await once(loading).then(
        () => true,
        () => false,
      );
      if (!worked) for (const id of loading) wanted.add(id);
      for (const tell of telling) tell(worked);
    }
    running = false;
    become(worked ? 'synced' : 'offline');
    if (worked) failures = 0;
    else {
      for (const tell of waiters.splice(0)) tell(false);
      scheduleRetry();
    }
  };

  const scheduleRetry = () => {
    if (stopped) return;
    retry = setTimeout(() => void run(), Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** failures));
    failures += 1;
  };

  const once = async (listIds: Set<string>) => {
    await sendAll();
    if (listsWanted) await loadLists();
    const here = new Set((await store.lists()).map(({ id }) => id));
    const [next] = listIds.size > 0 || askedAgain ? [] : backlog;
    for (const id of next === undefined ? listIds : [next]) {
      try {
        if (here.has(id)) await loadItems(id);
      } catch (error) {
        // To the back of the backlog, so that one list failing cannot hold up the others.
        if (backlog.delete(id)) backlog.add(id);
        throw error;
      }
      backlog.delete(id);
    }
  };

  const sendAll = async () => {
    for (;;) {
      const changes = await store.changes();
      // A photo takes a while, so it goes after everything else.
      const change = changes.find(({ kind }) => kind !== 'photo') ?? changes[0];
      if (!change || stopped) return;
      const patience = change.kind === 'photo' ? PHOTO_PATIENCE : PATIENCE;
      try {
        await store.sent(change.seq, await answerTo(send(change), patience));
      } catch (error) {
        await refuse(change, error);
      }
    }
  };

  const send = async (change: Change): Promise<Answer> => {
    const { listId } = change;
    switch (change.kind) {
      case 'add': {
        const { itemId: id, name, at } = change;
        return { saved: await items.add(listId, { id, name, at }) };
      }
      case 'edit':
        return { saved: await items.edit(listId, change.itemId, change.changes, change.at) };
      case 'photo': {
        const { itemId, photo, at } = change;
        const photoId = photo && (await photos.upload(listId, jpeg(photo)));
        return { saved: await photos.set(listId, itemId, photoId, at) };
      }
      case 'remove':
        await items.remove(listId, change.itemId);
        return { gone: [change.itemId] };
      case 'clear':
        return { gone: await items.clearChecked(listId, change.itemIds) };
    }
  };

  /** Drops a change the API refused. If it only failed, it stays, and this throws. */
  const refuse = async (change: QueuedChange, error: unknown) => {
    const code = codeOf(error);
    if (code === 'LIST_NOT_FOUND') {
      await store.forgetList(change.listId);
      return;
    }
    if (!isRefusal(code)) throw error;

    if (change.kind === 'add')
      for (const later of await store.changes())
        if ('itemId' in later && later.itemId === change.itemId) await store.sent(later.seq);
    const gone = code === 'ITEM_DELETED' && 'itemId' in change ? [change.itemId] : [];
    await store.sent(change.seq, { gone });
    for (const listener of listeners) listener({ change, code });
  };

  const loadLists = async () => {
    const before = (await store.lists()).map(({ id }) => id);
    const mine = await answerTo(lists.load());
    await store.saveLists(mine, before);
    listsWanted = false;
    if (allWanted) for (const { id } of mine) backlog.add(id);
    allWanted = false;
  };

  const loadItems = async (listId: string) => {
    try {
      await store.saveItems(listId, await answerTo(items.load(listId)));
    } catch (error) {
      if (codeOf(error) !== 'LIST_NOT_FOUND') throw error;
      await store.forgetList(listId);
    }
  };

  return {
    async change(change) {
      await store.queue(change);
      void run();
    },

    refresh(listId) {
      if (stopped) return Promise.resolve(false);
      return new Promise((resolve) => {
        listsWanted = true;
        if (listId !== undefined) wanted.add(listId);
        waiters.push(resolve);
        void run();
      });
    },

    wake() {
      failures = 0;
      listsWanted = true;
      allWanted = true;
      void run();
    },

    lostSignal() {
      become('offline');
    },

    status: () => status,

    onStatus(listener) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },

    onRefused(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    stop() {
      stopped = true;
      clearTimeout(retry);
      for (const tell of waiters.splice(0)) tell(false);
    },
  };
}

/** Waits for the API, but not forever. */
async function answerTo<T>(request: Promise<T>, patience = PATIENCE): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ApiProblem('OFFLINE'));
    }, patience);
  });
  try {
    return await Promise.race([request, tooLong]);
  } finally {
    clearTimeout(timer);
  }
}

const codeOf = (error: unknown): string => (error instanceof ApiProblem ? error.code : 'UNKNOWN');

/**
 * Whether the API refused the change for good. Anything else, such as no answer, a lapsed sign-in,
 * the API going wrong or a code this app does not know, keeps the change to try again, however long
 * that lasts: dropping it would lose someone's work, and the alarms say when the API keeps failing.
 */
const REFUSALS = new Set([
  'LIST_NOT_FOUND',
  'ITEM_DELETED',
  'ITEM_ID_INVALID',
  'NOT_ALLOWED',
  'TIME_INVALID',
  'TOO_MANY_ITEMS',
  'PHOTO_NOT_FOUND',
  // Not for good, but the person is told to try again later.
  'TOO_MANY_UPLOADS',
]);
const isRefusal = (code: string): boolean =>
  REFUSALS.has(code) || /^[A-Z_]+_(REQUIRED|TOO_LONG)$/.test(code);
