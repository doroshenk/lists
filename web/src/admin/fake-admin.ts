import { vi } from 'vitest';
import { AdminRefused, type AdminClient } from './admin';

/** An admin client for tests. By default it refuses, as most people are not admins. */
export const fakeAdmin = (parts: Partial<AdminClient> = {}): AdminClient => ({
  people: vi.fn(() => Promise.reject(new AdminRefused())),
  photos: vi.fn(() => Promise.reject(new AdminRefused())),
  log: vi.fn(() => Promise.reject(new AdminRefused())),
  ...parts,
});

/** An admin client for tests that answers, as for an admin, with nothing in it unless given. */
export const answeringAdmin = (parts: Partial<AdminClient> = {}): AdminClient =>
  fakeAdmin({
    people: vi.fn(() => Promise.resolve([])),
    photos: vi.fn(() => Promise.resolve({ email: '', photos: [] })),
    log: vi.fn(() => Promise.resolve([])),
    ...parts,
  });
