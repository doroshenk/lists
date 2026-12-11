export interface Profile {
  id: string;
  displayName: string | null;
}

export interface ProfileClient {
  load: () => Promise<Profile>;
  save: (displayName: string) => Promise<Profile>;
  /** A name to start from, or an empty string. */
  suggestedName: () => Promise<string>;
}

const STORAGE_KEY = 'lists-profile';

/** The profile is remembered on this phone once it has a name, so the app opens with no signal. */
export const hasRememberedProfile = (): boolean => localStorage.getItem(STORAGE_KEY) !== null;

export function rememberProfile(profile: Profile): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
}

export function forgetProfile(): void {
  localStorage.removeItem(STORAGE_KEY);
}
