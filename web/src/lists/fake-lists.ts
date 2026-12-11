import { vi } from 'vitest';
import type { List, ListsClient } from './lists';

export const GROCERIES: List = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Groceries',
  icon: '🛒',
  role: 'owner',
  activeCount: 6,
  starredCount: 2,
  members: [
    { id: 'u1', displayName: 'John', role: 'owner' },
    { id: 'u2', displayName: 'Alex', role: 'member' },
  ],
};

/** A lists client for tests whose person has one list, with parts replaced as needed. */
export const fakeLists = (parts: Partial<ListsClient> = {}): ListsClient => ({
  load: vi.fn(() => Promise.resolve([GROCERIES])),
  create: vi.fn((list) => Promise.resolve({ ...GROCERIES, ...list, members: [] })),
  rename: vi.fn<ListsClient['rename']>((id, name) => Promise.resolve({ ...GROCERIES, id, name })),
  setIcon: vi.fn<ListsClient['setIcon']>((id, icon) => Promise.resolve({ ...GROCERIES, id, icon })),
  remove: vi.fn(() => Promise.resolve()),
  ...parts,
});
