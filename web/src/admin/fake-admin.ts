import { vi } from 'vitest';
import { AdminRefused, type AdminClient } from './admin';

/** An admin client for tests. By default it refuses, as most people are not admins. */
export const fakeAdmin = (parts: Partial<AdminClient> = {}): AdminClient => ({
  people: vi.fn(() => Promise.reject(new AdminRefused())),
  ...parts,
});
