import { UserError } from './errors';

/** The Cognito group whose members may use the admin panel. Nothing in the app adds anyone to it. */
export const ADMINS = 'admins';

/**
 * Every field only admins may use. AppSync refuses them to anyone else first, from the
 * `@aws_cognito_user_pools(cognito_groups: ["admins"])` on each in api/schema.graphql; the
 * resolver checks again, so a mistake in either is not enough to let someone in.
 */
export const ADMIN_FIELDS: ReadonlySet<string> = new Set(['Query.adminPeople']);

/** Refuses anyone whose sign-in does not put them in the admins group. */
export function requireAdmin(groups: readonly string[] | null | undefined): void {
  if (!groups?.includes(ADMINS)) throw new UserError('NOT_ALLOWED');
}

/** One person, as the admin panel shows them. */
export interface AdminPerson {
  id: string;
}

/** Everyone who has an account. The details come in LST-101. */
export function adminPeople(): Promise<AdminPerson[]> {
  return Promise.resolve([]);
}
