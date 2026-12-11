import type { Field, Stamp } from '@lists/shared';

/** Each field has when it was last changed and by whom, or is null if it was never set. */
export interface Item {
  id: string;
  /** Who added it, and when. */
  created: Stamp;
  name: Field<string> | null;
  quantity: Field<string> | null;
  note: Field<string> | null;
  starred: Field<boolean> | null;
  checked: Field<boolean> | null;
  /** Null for a former member. */
  addedByName: string | null;
  /** Null if it is not checked off, or for a former member. */
  checkedByName: string | null;
  /** Set if it was added on this phone, and the API has not heard of it yet. */
  unsynced?: true;
}

export interface NewItem {
  id: string;
  name: string;
  /** When it was added, by this phone's clock. */
  at: number;
}

export interface ItemChanges {
  name?: string;
  quantity?: string;
  note?: string;
  starred?: boolean;
  checked?: boolean;
}

/** Most items the API clears in one request. */
export const CLEAR_MAX = 500;

export interface ItemsClient {
  load: (listId: string) => Promise<Item[]>;
  /** Sending the same item again after no answer is safe. */
  add: (listId: string, item: NewItem) => Promise<Item>;
  /** `at` is when it was changed, by this phone's clock. Gives back the item as it is afterwards. */
  edit: (listId: string, itemId: string, changes: ItemChanges, at: number) => Promise<Item>;
  remove: (listId: string, itemId: string) => Promise<void>;
  /** Deletes those of these items, CLEAR_MAX at most, that are still checked off. Gives back those now gone. */
  clearChecked: (listId: string, itemIds: string[]) => Promise<string[]>;
}
