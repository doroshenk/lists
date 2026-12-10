/**
 * The conflict rules in docs/plan.md, used by both the app and the server so every copy of a list
 * converges. Each field keeps its own last-write stamp, so edits to different fields never clash.
 * Merging gives the same result in any order (commutative, associative, idempotent).
 */

/** When an edit was made (device clock, ms) and by whom; `by` breaks ties in time. */
export interface Stamp {
  at: number;
  by: string;
}

export interface Field<T> {
  value: T;
  stamp: Stamp;
}

export interface ItemValues {
  name: string;
  quantity: string;
  note: string;
  /** Key of the item's one photo, or null once removed. */
  photo: string | null;
  starred: boolean;
  checked: boolean;
}

export interface ItemState {
  id: string;
  /** Who added the item, and when. */
  created: Stamp;
  /** Delete wins over any edit, so a deleted item keeps only this tombstone. */
  deleted: boolean;
  fields: { [K in keyof ItemValues]?: Field<ItemValues[K]> };
}

/** Orders stamps by time, then author, then value, so ties resolve the same way everywhere. */
function newer<T>(a: Field<T>, b: Field<T>): Field<T> {
  if (a.stamp.at !== b.stamp.at) return a.stamp.at > b.stamp.at ? a : b;
  if (a.stamp.by !== b.stamp.by) return a.stamp.by > b.stamp.by ? a : b;
  return JSON.stringify(a.value) >= JSON.stringify(b.value) ? a : b;
}

const earlier = (a: Stamp, b: Stamp): Stamp =>
  a.at < b.at || (a.at === b.at && a.by <= b.by) ? a : b;

export function mergeItem(a: ItemState, b: ItemState): ItemState {
  if (a.id !== b.id) throw new Error(`Cannot merge different items: ${a.id} and ${b.id}`);
  const created = earlier(a.created, b.created);
  if (a.deleted || b.deleted) return { id: a.id, created, deleted: true, fields: {} };

  const fields: Record<string, Field<unknown>> = { ...a.fields };
  for (const [name, theirs] of Object.entries(b.fields) as [string, Field<unknown>][]) {
    const ours = fields[name];
    fields[name] = ours ? newer(ours, theirs) : theirs;
  }
  return { id: a.id, created, deleted: false, fields: fields };
}

/** Applies one person's edit to some fields, as a merge, so an older edit never wins. */
export function applyEdit(item: ItemState, changes: Partial<ItemValues>, stamp: Stamp): ItemState {
  const fields: Record<string, Field<unknown>> = {};
  for (const name of Object.keys(changes) as (keyof ItemValues)[]) {
    const value = changes[name];
    if (value !== undefined) fields[name] = { value, stamp };
  }
  return mergeItem(item, { ...item, fields: fields });
}

/** Merges two copies of a list's items. Items are matched by id, so same-named adds are both kept. */
export function mergeItems(local: ItemState[], remote: ItemState[]): ItemState[] {
  const byId = new Map(local.map((item) => [item.id, item]));
  for (const item of remote) {
    const ours = byId.get(item.id);
    byId.set(item.id, ours ? mergeItem(ours, item) : item);
  }
  return [...byId.values()];
}
