import { vi } from 'vitest';
import type { AuthClient } from './client';

/** A signed-out auth client for tests, with parts replaced as needed. */
export const fakeAuth = (parts: Partial<AuthClient> = {}): AuthClient => ({
  start: vi.fn(() => Promise.resolve('signed-out' as const)),
  signInWithGoogle: vi.fn(() => Promise.resolve()),
  sendCode: vi.fn((email: string) => Promise.resolve({ email, confirms: 'sign-in' as const })),
  confirmCode: vi.fn(() => Promise.resolve('signed-in' as const)),
  signedInWith: vi.fn(() => 'code' as const),
  takeReturnPath: vi.fn(() => undefined),
  signOut: vi.fn((onLeaving: () => () => void) => {
    onLeaving();
    return Promise.resolve();
  }),
  ...parts,
});
