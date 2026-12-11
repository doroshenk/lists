import { vi } from 'vitest';
import type { ProfileClient } from './profile';

/** A profile client for tests whose person is called Alex, with parts replaced as needed. */
export const fakeProfile = (parts: Partial<ProfileClient> = {}): ProfileClient => ({
  userId: vi.fn(() => Promise.resolve('u1')),
  load: vi.fn(() => Promise.resolve({ id: 'u1', displayName: 'Alex' })),
  save: vi.fn((displayName: string) => Promise.resolve({ id: 'u1', displayName })),
  deleteAccount: vi.fn(() => Promise.resolve()),
  suggestedName: vi.fn(() => Promise.resolve('')),
  ...parts,
});
