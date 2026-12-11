import { vi } from 'vitest';
import { GROCERIES } from '../lists/fake-lists';
import type { InvitesClient, ReceivedInvite } from './invites';

export const COSTCO: ReceivedInvite = {
  listId: '22222222-2222-4222-8222-222222222222',
  listName: 'Costco',
  icon: '📦',
  activeCount: 12,
  members: GROCERIES.members,
  sentByName: 'John',
  expiresAt: new Date(2026, 11, 5, 9).getTime(),
  alreadyMember: false,
};

/** An invites client for tests, with parts replaced as needed. */
export const fakeInvites = (parts: Partial<InvitesClient> = {}): InvitesClient => ({
  create: vi.fn(() => Promise.resolve('the-token')),
  read: vi.fn(() => Promise.resolve(COSTCO)),
  accept: vi.fn(() => Promise.resolve({ ...GROCERIES, id: COSTCO.listId, name: 'Costco' })),
  decline: vi.fn(() => Promise.resolve()),
  ...parts,
});
