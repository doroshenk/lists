import { createContext, use } from 'react';
import type { SignInMethod } from './client';

/** What the app can do about being signed in. */
export interface Session {
  signedInWith: SignInMethod | undefined;
  signOut: () => Promise<void>;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession needs an AuthGate around it');
  return session;
}
