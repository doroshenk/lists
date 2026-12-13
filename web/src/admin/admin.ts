/** One person, as the admin panel shows them (api/schema.graphql). */
export interface AdminPerson {
  id: string;
  email: string;
  displayName: string | null;
  signedUpAt: number;
  signIn: 'google' | 'code' | 'both';
  lastActiveAt: number | null;
  listsOwned: number;
  listsJoined: number;
  activeItems: number;
  invitesSent: number;
  photosThisHour: number;
  codesThisHour: number;
  errorReportsToday: number;
  /** Blocked by an admin. */
  blocked: boolean;
  /** The admin looking. */
  you: boolean;
  /** Why they might need a look, in words. */
  flags: string[];
}

/** One person's photos (api/schema.graphql). */
export interface AdminPhotos {
  email: string;
  photos: { photoId: string; url: string }[];
}

/** One thing an admin did. */
export interface AdminLogEntry {
  at: number;
  action: string;
  email: string;
}

/** What the admin panel asks the API. Only admins are answered. */
export interface AdminClient {
  /** Everyone who has an account. */
  people(): Promise<AdminPerson[]>;
  /** The photos one person put on items. Looking is noted in the admin log. */
  photos(userId: string): Promise<AdminPhotos>;
  /** What admins have done, newest first. */
  log(): Promise<AdminLogEntry[]>;
  /** Refuses them everything and signs them out. */
  block(userId: string): Promise<void>;
  unblock(userId: string): Promise<void>;
  /** Deletes their account for good, once their email is typed to confirm. */
  remove(userId: string, email: string): Promise<void>;
}

/** The API refused, as the signed-in person is not an admin. */
export class AdminRefused extends Error {
  constructor() {
    super('Not an admin');
    this.name = 'AdminRefused';
  }
}
