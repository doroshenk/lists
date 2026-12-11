import { vi } from 'vitest';
import type { Item, ItemsClient } from './items';

const MINUTE = 60_000;

interface Parts {
  ago?: number;
  starred?: number;
  checked?: number;
  quantity?: string;
  note?: string;
  addedByName?: string | null;
}

/** An item for tests, added by Alex. `starred` and `checked` say how many minutes ago. */
export function fakeItem(name: string, parts: Parts = {}): Item {
  const { ago = 5, starred, checked, quantity, note, addedByName = 'Alex' } = parts;
  const field = <T>(value: T, minutes: number) => ({
    value,
    stamp: { at: Date.now() - minutes * MINUTE, by: 'u2' },
  });
  const nameField = field(name, ago);
  return {
    id: `id-${name}`,
    created: nameField.stamp,
    name: nameField,
    quantity: quantity === undefined ? null : field(quantity, ago),
    note: note === undefined ? null : field(note, ago),
    starred: starred === undefined ? null : field(true, starred),
    checked: checked === undefined ? null : field(true, checked),
    addedByName,
    photo: null,
    checkedByName: checked === undefined ? null : 'Alex',
  };
}

/** An items client for tests that has these items, and takes every change. */
export function fakeItems(items: Item[] = [], parts: Partial<ItemsClient> = {}): ItemsClient {
  const byId = new Map(items.map((item) => [item.id, item]));
  const me = (at: number) => ({ at, by: 'u1' });
  return {
    load: vi.fn(() => Promise.resolve([...byId.values()])),
    add: vi.fn<ItemsClient['add']>((_, { id, name, at }) => {
      const item = { ...fakeItem(name), id, created: me(at), addedByName: 'John' };
      byId.set(id, item);
      return Promise.resolve(item);
    }),
    edit: vi.fn<ItemsClient['edit']>((_, id, changes, at) => {
      const before = byId.get(id);
      if (!before) return Promise.reject(new Error(`No item ${id}`));
      const after: Item = { ...before };
      for (const name of ['name', 'quantity', 'note'] as const) {
        const value = changes[name];
        if (value !== undefined) after[name] = { value, stamp: me(at) };
      }
      if (changes.starred !== undefined) after.starred = { value: changes.starred, stamp: me(at) };
      if (changes.checked !== undefined) {
        after.checked = { value: changes.checked, stamp: me(at) };
        after.checkedByName = changes.checked ? 'John' : null;
      }
      byId.set(id, after);
      return Promise.resolve(after);
    }),
    remove: vi.fn<ItemsClient['remove']>(() => Promise.resolve()),
    clearChecked: vi.fn<ItemsClient['clearChecked']>((_, ids) => Promise.resolve(ids)),
    ...parts,
  };
}
