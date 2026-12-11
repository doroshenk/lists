import { Dexie, liveQuery, type EntityTable, type Table } from 'dexie';
import type { Item, ItemChanges } from '../items/items';
import type { List, Member } from '../lists/lists';

/** Something done on this phone, for the API to hear about. */
export type Change = { listId: string } & (
  | { kind: 'add'; itemId: string; name: string; at: number }
  | { kind: 'edit'; itemId: string; changes: ItemChanges; at: number }
  | { kind: 'remove'; itemId: string }
  | { kind: 'clear'; itemIds: string[] }
);

/** `seq` says which came first. */
export type QueuedChange = Change & { seq: number };

/** A photo waiting to be sent. An item has only one. */
export interface PendingPhoto {
  itemId: string;
  listId: string;
  photo: Blob;
}

/** What is kept on this phone for one person, so the app works with no signal. */
export interface Store {
  /** In the order they were saved. */
  lists: () => Promise<List[]>;
  /** Replaces every list. Everything to do with one that is gone goes too. */
  /**
   * Keeps the lists the API has, in its order, and drops the rest with everything to do with them:
   * changes to a list the person is no longer on would only be refused. Lists are made through the
   * API, never on the phone, so none is waiting to reach it.
   */
  saveLists: (lists: List[]) => Promise<void>;
  /** Keeps a list the API has just answered with. */
  saveList: (list: List) => Promise<void>;
  /** Drops a list, and everything to do with it. */
  forgetList: (listId: string) => Promise<void>;

  items: (listId: string) => Promise<Item[]>;
  /**
   * Replaces everything on a list with what the API has. Changes made on the phone are not item
   * rows: they wait in the outbox, which is sent before items are loaded again.
   */
  saveItems: (listId: string, items: Item[]) => Promise<void>;
  saveItem: (listId: string, item: Item) => Promise<void>;

  /** Changes the API has not heard about, oldest first. */
  changes: () => Promise<QueuedChange[]>;
  queue: (change: Change) => Promise<void>;
  sent: (seq: number) => Promise<void>;

  photos: () => Promise<PendingPhoto[]>;
  savePhoto: (photo: PendingPhoto) => Promise<void>;
  forgetPhoto: (itemId: string) => Promise<void>;

  /** Reads something now, and again whenever it changes. Gives back a way to stop. */
  watch: <T>(read: () => Promise<T>, onChange: (value: T) => void) => () => void;
  close: () => void;
  /** Deletes everything, for good. */
  erase: () => Promise<void>;
}

class Tables extends Dexie {
  lists!: EntityTable<Omit<List, 'members'> & { position: number }, 'id'>;
  members!: Table<Member & { listId: string; position: number }, [string, string]>;
  items!: Table<Item & { listId: string }, [string, string]>;
  // TypeScript loses track of a union's parts here, so `changes` puts them back.
  outbox!: EntityTable<{ seq: number; listId: string }, 'seq'>;
  photos!: EntityTable<PendingPhoto, 'itemId'>;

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

  const putList = async ({ members, ...list }: List, position: number) => {
    await db.lists.put({ ...list, position });
    await db.members.where({ listId: list.id }).delete();
    await db.members.bulkPut(
      members.map((member, i) => ({ ...member, listId: list.id, position: i })),
    );
  };
  const dropList = async (listId: string) => {
    await db.lists.delete(listId);
    for (const table of [db.members, db.items, db.outbox, db.photos])
      await table.where({ listId }).delete();
  };

  return {
    async lists() {
      const [lists, members] = await Promise.all([
        db.lists.orderBy('position').toArray(),
        db.members.toArray(),
      ]);
      members.sort((a, b) => a.position - b.position);
      return lists.map((list) => ({
        ...without(list, 'position'),
        members: members
          .filter(({ listId }) => listId === list.id)
          .map((member) => without(member, 'listId', 'position')),
      }));
    },

    saveLists: (lists) =>
      together(async () => {
        const kept = new Set(lists.map(({ id }) => id));
        for (const id of await db.lists.toCollection().primaryKeys())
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

    async items(listId) {
      const rows = await db.items.where({ listId }).toArray();
      return rows.map((row) => without(row, 'listId'));
    },

    saveItems: (listId, items) =>
      together(async () => {
        await db.items.where({ listId }).delete();
        await db.items.bulkPut(items.map((item) => ({ ...item, listId })));
      }),

    async saveItem(listId, item) {
      await db.items.put({ ...item, listId });
    },

    async changes() {
      return (await db.outbox.orderBy('seq').toArray()) as QueuedChange[];
    },

    async queue(change) {
      await db.outbox.add(change);
    },

    sent: (seq) => db.outbox.delete(seq),

    photos: () => db.photos.toArray(),

    async savePhoto(photo) {
      await db.photos.put(photo);
    },

    forgetPhoto: (itemId) => db.photos.delete(itemId),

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
