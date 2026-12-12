import { scanAll, type Db, type Row } from './db';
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

/** An account, as Cognito has it. */
export interface Account {
  /** Cognito's user name, which the sign-ins table goes by. */
  username: string;
  /** The person's id everywhere else (`sub`). */
  id: string;
  email: string;
  createdAt: number;
  /** Whether a Google account is linked to it. */
  google: boolean;
  enabled: boolean;
}

/** What the admin panel reads besides the table. */
export interface Directory {
  accounts(): Promise<Account[]>;
  /** Every row of the sign-ins table (api/src/auth/pre-authentication.ts). */
  signIns(): Promise<Row[]>;
  /** Deletes everything the sign-ins table has on this Cognito user name. */
  forgetSignIns(username: string): Promise<void>;
}

/** One person, as the admin panel shows them. Nothing on their lists, not even list names. */
export interface AdminPerson {
  id: string;
  email: string;
  displayName: string | null;
  signedUpAt: number;
  signIn: 'google' | 'code' | 'both';
  lastActiveAt: number | null;
  listsOwned: number;
  listsJoined: number;
  /** Items they added that are still to get, on any list. */
  activeItems: number;
  /** Their invites nobody has answered yet. */
  invitesSent: number;
  photosThisHour: number;
  codesThisHour: number;
  /** Errors the app reported for them in the last 24 hours. */
  errorReportsToday: number;
}

const HOUR = 3_600_000;

/** Tallies for each person, by their id or their Cognito user name. */
class Tally {
  private readonly counts = new Map<string, number>();
  add(who: unknown, by = 1): void {
    if (typeof who === 'string') this.counts.set(who, (this.counts.get(who) ?? 0) + by);
  }
  of(who: string): number {
    return this.counts.get(who) ?? 0;
  }
}

/**
 * Everyone who has an account, newest first. It reads the whole table, which is fine at the size
 * of one family and its friends. A row past its expiry counts as gone, as everywhere else.
 */
export async function adminPeople(
  db: Db,
  directory: Directory,
  now: number,
): Promise<AdminPerson[]> {
  const [accounts, rows, signIns] = await Promise.all([
    directory.accounts(),
    scanAll(db),
    directory.signIns(),
  ]);
  const hour = Math.floor(now / HOUR);
  const live = (row: Row) => typeof row.expiresAt !== 'number' || row.expiresAt * 1000 > now;

  const names = new Map<string, string>();
  const active = new Map<string, number>();
  const owned = new Tally();
  const joined = new Tally();
  const items = new Tally();
  const invites = new Tally();
  const photos = new Tally();
  const reports = new Tally();
  for (const row of rows.filter(live)) {
    const pk = String(row.pk);
    const sk = String(row.sk);
    const user = pk.startsWith('USER#') ? pk.slice('USER#'.length) : undefined;
    if (sk === 'META') owned.add(row.ownerId);
    else if (sk.startsWith('MEMBER#') && row.role !== 'owner')
      joined.add(sk.slice('MEMBER#'.length));
    else if (sk.startsWith('ITEM#') && isActive(row))
      items.add((row.created as { by?: unknown } | undefined)?.by);
    else if (sk === 'INVITE') invites.add(row.sentBy);
    else if (user && sk === 'PROFILE' && typeof row.displayName === 'string')
      names.set(user, row.displayName);
    else if (user && sk === 'ACTIVE' && typeof row.at === 'number') active.set(user, row.at);
    else if (user && sk === `UPLOADS#${String(hour)}`) photos.add(user, Number(row.count));
    else if (user && sk.startsWith('REPORTS#') && hourOf(sk) > hour - 24)
      reports.add(user, Number(row.count));
  }

  const codes = new Tally();
  const usedCodes = new Set<string>();
  for (const row of signIns.filter(live)) {
    const username = String(row.pk).slice('USER#'.length);
    if (row.sk === `HOUR#${String(hour)}`) codes.add(username, Number(row.count));
    if (row.sk === 'CODE') usedCodes.add(username);
  }

  return accounts
    .map((account): AdminPerson => ({
      id: account.id,
      email: account.email,
      displayName: names.get(account.id) ?? null,
      signedUpAt: account.createdAt,
      signIn: !account.google ? 'code' : usedCodes.has(account.username) ? 'both' : 'google',
      lastActiveAt: active.get(account.id) ?? null,
      listsOwned: owned.of(account.id),
      listsJoined: joined.of(account.id),
      activeItems: items.of(account.id),
      invitesSent: invites.of(account.id),
      photosThisHour: photos.of(account.id),
      codesThisHour: codes.of(account.username),
      errorReportsToday: reports.of(account.id),
    }))
    .sort((a, b) => b.signedUpAt - a.signedUpAt);
}

/** Not deleted, and not checked off. */
function isActive(row: Row): boolean {
  const fields = row.fields as { checked?: { value?: unknown } } | undefined;
  return row.deleted !== true && fields?.checked?.value !== true;
}

const hourOf = (sk: string): number => Number(sk.slice(sk.indexOf('#') + 1));
