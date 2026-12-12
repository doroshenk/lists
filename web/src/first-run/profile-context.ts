import { createContext, use } from 'react';

/** The signed-in person's profile. Inside the app they always have a name. */
export interface ProfileInApp {
  id: string;
  displayName: string;
  save: (displayName: string) => Promise<void>;
  /** Deletes their account. They should be signed out after that. */
  deleteAccount: () => Promise<void>;
}

export const ProfileContext = createContext<ProfileInApp | null>(null);

export function useProfile(): ProfileInApp {
  const profile = use(ProfileContext);
  if (!profile) throw new Error('useProfile needs a FirstRunGate around it');
  return profile;
}
