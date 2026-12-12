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
  /** Why they might need a look, in words. */
  flags: string[];
}

/** What the admin panel asks the API. Only admins are answered. */
export interface AdminClient {
  /** Everyone who has an account. */
  people(): Promise<AdminPerson[]>;
}

/** The API refused, as the signed-in person is not an admin. */
export class AdminRefused extends Error {
  constructor() {
    super('Not an admin');
    this.name = 'AdminRefused';
  }
}
