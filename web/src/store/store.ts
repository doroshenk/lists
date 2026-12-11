import { Dexie, liveQuery, type EntityTable, type Table } from 'dexie';
import type { Item, ItemChanges } from '../items/items';
import type { List, Member } from '../lists/lists';

/** Something done on this phone, for the API to hear about. */
export type Change = { listId: string } & (
  | { kind: 'add'; itemId: string; name: string; at: number }
  | { kind: 'edit'; itemId: string; changes: ItemChanges; at: number }
  /**
   * The JPEG to put on an item, or null to take its photo off. Not as a Blob, which an iPhone
   * will not keep while browsing privately.
   */
  | { kind: 'photo'; itemId: string; photo: ArrayBuffer | null; at: number }
  | { kind: 'remove'; itemId: string }
  | { kind: 'clear'; itemIds: string[] }
);

/** `seq` says which came first. */
export type QueuedChange = Change & { seq: number };

/** What the API made of a change: an item as it is now, or some that are gone. */
export interface Answer {
  saved?: Item;
  gone?: string[];
}

export interface OpenList {
  list: List;
  /** Undefined if they have never loaded. */
  items: Item[] | undefined;
  /** Those to this list, oldest first. */
  changes: QueuedChange[];
}

/** What is kept on this phone for one person, so the app works with no signal. */
export interface Store {
  /** In the order they were saved. */
  lists: () => Promise<List[]>;
  /**
   * Keeps the lists the API has, in its order, and drops the rest with everything to do with them:
   * changes to a list the person is no longer on would only be refused. Lists are made through the
   * API, never on the phone, so none is waiting to reach it. Only the lists in `before`, by default
   * all of them, can be dropped, so one saved while the API was being asked stays.
   */
  saveLists: (lists: List[], before?: string[]) => Promise<void>;
  /** Keeps a list the API has just answered with. */
  saveList: (list: List) => Promise<void>;
  /** Drops a list, and everything to do with it. */
  forgetList: (listId: string) => Promise<void>;

  items: (listId: string) => Promise<Item[]>;
  /**
   * Replaces everything on a list with what the API has, if the list is here. Changes made on the
   * phone are not item rows: they wait in the outbox, which is sent before items are loaded again.
   */
  saveItems: (listId: string, items: Item[]) => Promise<void>;

  /** A list and everything to do with it, all read at one moment. */
  open: (listId: string) => Promise<OpenList | undefined>;
  /** Likewise, for every list. */
  all: () => Promise<OpenList[]>;

  /** Changes the API has not heard about, oldest first. */
  changes: () => Promise<QueuedChange[]>;
  queue: (change: Change) => Promise<void>;
  /** Drops a change, and keeps what the API made of it. */
  sent: (seq: number, answer?: Answer) => Promise<void>;

  /** Reads something now, and again whenever it changes. Gives back a way to stop. */
  watch: <T>(read: () => Promise<T>, onChange: (value: T) => void) => () => void;
  close: () => void;
  /** Deletes everything, for good. */
  erase: () => Promise<void>;
}

class Tables extends Dexie {
  lists!: EntityTable<Omit<List, 'members'> & { position: number; hasItems: boolean }, 'id'>;
  members!: Table<Member & { listId: string; position: number }, [string, string]>;
  items!: Table<Item & { listId: string }, [string, string]>;
  // TypeScript loses track of a union's parts here, so `changes` puts them back.
  outbox!: EntityTable<{ seq: number; listId: string }, 'seq'>;

  constructor(userId: string) {
    super(`lists-${userId}`);
    // Never change this. To change the tables, add a version 2.
    this.version(1).stores({
      lists: 'id, position',
      members: '[listId+id], listId',
      items: '[listId+id], listId',
      outbox: '++seq, listId',
      // Item ids are UUIDs made with the item, so one never names items on two lists.
      photos: 'itemId, listId',
    });
  }
}

/** Each person has a store of their own, in case two of them sign in on one phone. */
export function openStore(userId: string): Store {
  const db = new Tables(userId);

  /** Does all of it, or none. */
  const together = (work: () => Promise<void>): Promise<void> =>
    db.transaction('rw', db.tables, work);

  /** Reads everything as it is at one moment. */
  const atOnce = <T>(read: () => Promise<T>): Promise<T> => db.transaction('r', db.tables, read);

  const putList = async ({ members, ...list }: List, position: number) => {
    const hasItems = (await db.lists.get(list.id))?.hasItems ?? false;
    await db.lists.put({ ...list, position, hasItems });
    await db.members.where({ listId: list.id }).delete();
    await db.members.bulkPut(
      members.map((member, i) => ({ ...member, listId: list.id, position: i })),
    );
  };
  const dropList = async (listId: string) => {
    await db.lists.delete(listId);
    for (const table of [db.members, db.items, db.outbox]) await table.where({ listId }).delete();
  };

  /** The changes waiting to be sent about these items alone, of those that pass. */
  const changesTo = (
    listId: string,
    itemIds: string[],
    passes: (change: QueuedChange) => boolean = () => true,
  ) =>
    db.outbox.where({ listId }).filter((row) => {
      const change = row as QueuedChange;
      return change.kind !== 'clear' && itemIds.includes(change.itemId) && passes(change);
    });

  const readLists = async (): Promise<List[]> => {
    const [lists, members] = await Promise.all([
      db.lists.orderBy('position').toArray(),
      db.members.toArray(),
    ]);
    members.sort((a, b) => a.position - b.position);
    return lists.map((list) => ({
      ...without(list, 'position', 'hasItems'),
      members: members
        .filter(({ listId }) => listId === list.id)
        .map((member) => without(member, 'listId', 'position')),
    }));
  };
  const readItems = async (listId: string): Promise<Item[]> => {
    const rows = await db.items.where({ listId }).toArray();
    return rows.map((row) => without(row, 'listId'));
  };

  const readOpen = async (list: List): Promise<OpenList> => {
    const row = await db.lists.get(list.id);
    const changes = await db.outbox.where({ listId: list.id }).sortBy('seq');
    return {
      list,
      items: row?.hasItems ? await readItems(list.id) : undefined,
      changes: changes as QueuedChange[],
    };
  };

  return {
    lists: readLists,

    saveLists: (lists, before) =>
      together(async () => {
        const kept = new Set(lists.map(({ id }) => id));
        for (const id of before ?? (await db.lists.toCollection().primaryKeys()))
          if (!kept.has(id)) await dropList(id);
        for (const [position, list] of lists.entries()) await putList(list, position);
      }),

    saveList: (list) =>
      together(async () => {
        const before = await db.lists.get(list.id);
        const last = await db.lists.orderBy('position').last();
        await putList(list, before?.position ?? (last?.position ?? -1) + 1);
      }),

    forgetList: (listId) => together(() => dropList(listId)),

    items: readItems,

    saveItems: (listId, items) =>
      together(async () => {
        const list = await db.lists.get(listId);
        if (!list) return;
        await db.lists.put({ ...list, hasItems: true });
        await db.items.where({ listId }).delete();
        await db.items.bulkPut(items.map((item) => ({ ...item, listId })));
      }),

    open: (listId) =>
      atOnce(async () => {
        const list = (await readLists()).find(({ id }) => id === listId);
        return list && readOpen(list);
      }),

    all: () =>
      atOnce(async () => {
        const all: OpenList[] = [];
        for (const list of await readLists()) all.push(await readOpen(list));
        return all;
      }),

    async changes() {
      return (await db.outbox.orderBy('seq').toArray()) as QueuedChange[];
    },

    queue: (change) =>
      together(async () => {
        // Only the last photo put on an item matters, and they are big.
        if (change.kind === 'photo')
          await changesTo(change.listId, [change.itemId], ({ kind }) => kind === 'photo').delete();
        // A copy, because Dexie writes the new number on what it is given.
        await db.outbox.add({ ...change });
      }),

    sent: (seq, { saved, gone = [] } = {}) =>
      together(async () => {
        const change = await db.outbox.get(seq);
        if (!change) return;
        const { listId } = change;
        await db.outbox.delete(seq);
        await db.items.bulkDelete(gone.map((id): [string, string] => [listId, id]));
        await changesTo(listId, gone).delete();
        if (saved) await db.items.put({ ...saved, listId });
      }),

    watch(read, onChange) {
      const subscription = liveQuery(read).subscribe(onChange);
      return () => {
        subscription.unsubscribe();
      };
    },

    close() {
      db.close();
    },

    erase: () => db.delete(),
  };
}

/** A copy of a row without the parts only the store needs. */
function without<T extends object, K extends keyof T>(row: T, ...names: K[]): Omit<T, K> {
  const kept = Object.entries(row).filter(([name]) => !(names as string[]).includes(name));
  return Object.fromEntries(kept) as Omit<T, K>;
}
