/** One person, as the admin panel shows them. */
export interface AdminPerson {
  id: string;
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
