import type { Field } from '@lists/shared';
import type { Item, ItemChanges } from '../items/items';
import { jpeg } from '../photos/photos';
import type { Change } from '../store/store';

interface Me {
  id: string;
  displayName: string;
}

/**
 * What to show on a list: what the API last said is on it, with the changes it has not heard
 * about yet. It is worked out afresh each time, so a change the API refuses needs no undoing.
 */
export function withPending(items: Item[], changes: Change[], me: Me): Item[] {
  return changes.reduce((shown, change) => {
    switch (change.kind) {
      case 'add':
        // The answer may be all that got lost.
        return shown.some(({ id }) => id === change.itemId) ? shown : [...shown, added(change, me)];
      case 'edit':
        return shown.map((item) =>
          item.id === change.itemId ? edited(item, change.changes, change.at, me) : item,
        );
      case 'photo':
        return shown.map((item) =>
          item.id === change.itemId && isLater(item.photo, change.at)
            ? { ...item, localPhoto: change.photo && jpeg(change.photo) }
            : item,
        );
      case 'remove':
        return shown.filter(({ id }) => id !== change.itemId);
      case 'clear':
        return shown.filter(({ id, checked }) => !checked?.value || !change.itemIds.includes(id));
    }
  }, items);
}

function added({ itemId, name, at }: Change & { kind: 'add' }, me: Me): Item {
  const stamp = { at, by: me.id };
  return {
    id: itemId,
    created: stamp,
    name: { value: name, stamp },
    quantity: null,
    note: null,
    starred: null,
    checked: null,
    photo: null,
    addedByName: me.displayName,
    checkedByName: null,
    unsynced: true,
  };
}

/** Whether a change made then would replace what is there. */
const isLater = (field: Field<unknown> | null, at: number): boolean => (field?.stamp.at ?? 0) <= at;

function edited(item: Item, changes: ItemChanges, at: number, me: Me): Item {
  const stamp = { at, by: me.id };
  const after = { ...item };
  for (const name of ['name', 'quantity', 'note'] as const) {
    const value = changes[name];
    if (value !== undefined && isLater(item[name], at)) after[name] = { value, stamp };
  }
  if (changes.starred !== undefined && isLater(item.starred, at))
    after.starred = { value: changes.starred, stamp };
  if (changes.checked !== undefined && isLater(item.checked, at)) {
    after.checked = { value: changes.checked, stamp };
    after.checkedByName = changes.checked ? me.displayName : null;
  }
  return after;
}
