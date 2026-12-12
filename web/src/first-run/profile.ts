export interface Profile {
  id: string;
  displayName: string | null;
}

export interface NamedProfile extends Profile {
  displayName: string;
}

export interface ProfileClient {
  /** Who is signed in, or undefined when there is no signal to find out. */
  userId: () => Promise<string | undefined>;
  load: () => Promise<Profile>;
  save: (displayName: string) => Promise<NamedProfile>;
  /** Deletes the account, for good. */
  deleteAccount: () => Promise<void>;
  /** A name to start from, or an empty string. */
  suggestedName: () => Promise<string>;
}

const STORAGE_KEY = 'lists-profile';

/** The profile is remembered on this phone once it has a name, so the app opens with no signal. */
export function recallProfile(userId: string | undefined): NamedProfile | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as NamedProfile | null;
    // With no signal it can only be whoever was signed in last: signing in needs one.
    return saved && (userId === undefined || saved.id === userId) ? saved : undefined;
  } catch {
    return undefined;
  }
}

export function rememberProfile(profile: NamedProfile): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
}

/** Gives back a way to remember the profile again. */
export function forgetProfile(): () => void {
  const saved = localStorage.getItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  return () => {
    if (saved !== null) localStorage.setItem(STORAGE_KEY, saved);
  };
}
