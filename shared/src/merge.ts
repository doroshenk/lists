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

const isString = (v: unknown): v is string => typeof v === 'string';
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';

/** The item fields and the type each must have. Anything else from another device is dropped. */
const FIELD_TYPES: { [K in keyof ItemValues]: (v: unknown) => boolean } = {
  name: isString,
  quantity: isString,
  note: isString,
  photo: (v) => v === null || isString(v),
  starred: isBoolean,
  checked: isBoolean,
};
const FIELD_NAMES = Object.keys(FIELD_TYPES) as (keyof ItemValues)[];

const isStamp = (v: unknown): v is Stamp =>
  typeof v === 'object' &&
  v !== null &&
  Number.isFinite((v as Stamp).at) &&
  isString((v as Stamp).by);

/** Reads one field only if it is an own, well-formed property: never `__proto__` or extras. */
function validField(
  fields: ItemState['fields'],
  name: keyof ItemValues,
): Field<unknown> | undefined {
  if (!Object.hasOwn(fields, name)) return undefined;
  const field: unknown = fields[name];
  if (typeof field !== 'object' || field === null) return undefined;
  const { value, stamp } = field as Field<unknown>;
  return FIELD_TYPES[name](value) && isStamp(stamp) ? { value, stamp } : undefined;
}

/**
 * Returns a clean copy of an item from another device or the network, or null if it cannot be
 * trusted at all (no string id, no valid creation stamp, or no fields object).
 */
export function sanitizeItem(input: unknown): ItemState | null {
  if (typeof input !== 'object' || input === null) return null;
  // Read as untyped data: nothing about it is known yet.
  const { id, created, deleted, fields: rawFields } = input as Record<string, unknown>;
  if (!isString(id) || !isStamp(created)) return null;
  if (typeof rawFields !== 'object' || rawFields === null) return null;
  if (typeof deleted !== 'boolean') return null;
  const stamp = { at: created.at, by: created.by };
  if (deleted) return { id, created: stamp, deleted: true, fields: {} };

  const fields: Partial<Record<keyof ItemValues, Field<unknown>>> = {};
  for (const name of FIELD_NAMES) {
    const field = validField(rawFields, name);
    if (field) fields[name] = field;
  }
  return { id, created: stamp, deleted: false, fields: fields as ItemState['fields'] };
}

export function mergeItem(left: ItemState, right: ItemState): ItemState {
  const a = sanitizeItem(left);
  const b = sanitizeItem(right);
  if (!a || !b) throw new Error('Cannot merge a malformed item');
  if (a.id !== b.id) throw new Error(`Cannot merge different items: ${a.id} and ${b.id}`);
  const created = earlier(a.created, b.created);
  if (a.deleted || b.deleted) return { id: a.id, created, deleted: true, fields: {} };

  const fields: Partial<Record<keyof ItemValues, Field<unknown>>> = {};
  for (const name of FIELD_NAMES) {
    const ours = validField(a.fields, name);
    const theirs = validField(b.fields, name);
    const winner = ours && theirs ? newer(ours, theirs) : (ours ?? theirs);
    if (winner) fields[name] = winner;
  }
  return { id: a.id, created, deleted: false, fields: fields as ItemState['fields'] };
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

/**
 * Merges two copies of a list's items. Items are matched by id, so same-named adds are both kept.
 * The result is sorted by id, so it is the same whichever copy is local. Items too malformed to
 * trust are returned in `rejected` rather than silently lost, so the caller can decide.
 */
export function mergeItems(
  local: ItemState[],
  remote: ItemState[],
): { items: ItemState[]; rejected: unknown[] } {
  const byId = new Map<string, ItemState>();
  const rejected: unknown[] = [];
  for (const input of [...local, ...remote]) {
    const item = sanitizeItem(input);
    if (!item) {
      rejected.push(input);
      continue;
    }
    const ours = byId.get(item.id);
    byId.set(item.id, ours ? mergeItem(ours, item) : item);
  }
  const items = [...byId.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return { items, rejected };
}
