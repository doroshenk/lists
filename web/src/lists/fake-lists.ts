import { vi } from 'vitest';
import type { List, ListsClient } from './lists';

export const GROCERIES: List = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Groceries',
  icon: '🛒',
  theme: null,
  role: 'owner',
  activeCount: 6,
  starredCount: 2,
  muted: false,
  members: [
    { id: 'u1', displayName: 'John', role: 'owner', joinedAt: 1 },
    { id: 'u2', displayName: 'Alex', role: 'member', joinedAt: 2 },
  ],
};

/** A lists client for tests whose person has one list, with parts replaced as needed. */
export const fakeLists = (parts: Partial<ListsClient> = {}): ListsClient => ({
  load: vi.fn(() => Promise.resolve([GROCERIES])),
  create: vi.fn((list) => Promise.resolve({ ...GROCERIES, ...list, members: [] })),
  rename: vi.fn<ListsClient['rename']>((id, name) => Promise.resolve({ ...GROCERIES, id, name })),
  setIcon: vi.fn<ListsClient['setIcon']>((id, icon) => Promise.resolve({ ...GROCERIES, id, icon })),
  setTheme: vi.fn<ListsClient['setTheme']>((id, theme) =>
    Promise.resolve({ ...GROCERIES, id, theme }),
  ),
  setMuted: vi.fn<ListsClient['setMuted']>((id, muted) =>
    Promise.resolve({ ...GROCERIES, id, muted }),
  ),
  removeMember: vi.fn(() => Promise.resolve()),
  leave: vi.fn(() => Promise.resolve()),
  transfer: vi.fn<ListsClient['transfer']>((id, memberId) =>
    Promise.resolve({
      ...GROCERIES,
      id,
      role: 'member',
      members: GROCERIES.members.map((member) => ({
        ...member,
        role: member.id === memberId ? 'owner' : 'member',
      })),
    }),
  ),
  remove: vi.fn(() => Promise.resolve()),
  ...parts,
});
