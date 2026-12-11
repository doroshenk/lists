export interface Profile {
  id: string;
  displayName: string | null;
}

export interface ProfileClient {
  /** Who is signed in, or undefined when there is no signal to find out. */
  userId: () => Promise<string | undefined>;
  load: () => Promise<Profile>;
  save: (displayName: string) => Promise<Profile>;
  /** A name to start from, or an empty string. */
  suggestedName: () => Promise<string>;
}

const STORAGE_KEY = 'lists-profile';

/** The profile is remembered on this phone once it has a name, so the app opens with no signal. */
export function remembers(userId: string | undefined): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { id?: string } | null;
    // With no signal it can only be whoever was signed in last: signing in needs one.
    return saved !== null && (userId === undefined || saved.id === userId);
  } catch {
    return false;
  }
}

export function rememberProfile(profile: Profile): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
}

export function forgetProfile(): void {
  localStorage.removeItem(STORAGE_KEY);
}
