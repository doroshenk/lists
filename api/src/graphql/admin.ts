import { MAX_SIGN_INS_AN_HOUR } from '../auth/pre-authentication';
import { noteAdminAction } from './admin-log';
import { scanAll, type Db, type Row } from './db';
import { UserError } from './errors';
import { MAX_MEMBERS } from './invites';
import { UPLOADS_PER_HOUR } from './item-photo';
import { photoName, type Photos } from './photos';
import { MAX_ACTIVE } from './items';
import { MAX_LISTS } from './lists';

/** The Cognito group whose members may use the admin panel. Nothing in the app adds anyone to it. */
export const ADMINS = 'admins';

/**
 * Every field only admins may use. AppSync refuses them to anyone else first, from the
 * `@aws_cognito_user_pools(cognito_groups: ["admins"])` on each in api/schema.graphql; the
 * resolver checks again, so a mistake in either is not enough to let someone in.
 */
export const ADMIN_FIELDS: ReadonlySet<string> = new Set([
  'Query.adminPeople',
  'Query.adminPhotos',
  'Query.adminLog',
  'Mutation.adminBlock',
  'Mutation.adminUnblock',
  'Mutation.adminDelete',
]);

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
  /** Turns the account off in Cognito and ends its sessions everywhere. */
  block(username: string): Promise<void>;
  /** Turns it back on. */
  unblock(username: string): Promise<void>;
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
  /** Blocked by an admin, so the API refuses them and they cannot sign in. */
  blocked: boolean;
  /** The admin asking. */
  you: boolean;
  /** Why they might need a look, in words. Empty if nothing stands out. */
  flags: string[];
}

/** docs/plan.md, "Admin panel": flagged at 80% of a limit. */
const NEAR = 0.8;
const REPORTS_FLAGGED = 3;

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
  callerId?: string,
): Promise<AdminPerson[]> {
  const [accounts, rows, signIns] = await Promise.all([
    directory.accounts(),
    scanAll(db),
    directory.signIns(),
  ]);
  const hour = Math.floor(now / HOUR);
  const live = (row: Row) => typeof row.expiresAt !== 'number' || row.expiresAt * 1000 > now;

  const names = new Map<string, string>();
  const listCounts = new Map<string, number>();
  const mostItems = new Most();
  const mostMembers = new Most();
  const active = new Map<string, number>();
  const blocked = new Set<string>();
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
    if (sk === 'META') {
      owned.add(row.ownerId);
      mostItems.see(row.ownerId, Number(row.activeCount ?? 0));
      mostMembers.see(row.ownerId, Number(row.memberCount ?? 0));
    } else if (sk.startsWith('MEMBER#') && row.role !== 'owner')
      joined.add(sk.slice('MEMBER#'.length));
    else if (sk.startsWith('ITEM#') && isActive(row))
      items.add((row.created as { by?: unknown } | undefined)?.by);
    else if (sk === 'INVITE') invites.add(row.sentBy);
    else if (user && sk === 'PROFILE') {
      if (typeof row.displayName === 'string') names.set(user, row.displayName);
      listCounts.set(user, Number(row.listCount ?? 0));
    } else if (user && sk === 'ACTIVE' && typeof row.at === 'number') active.set(user, row.at);
    else if (user && sk === 'BLOCKED') blocked.add(user);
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
    .map((account): AdminPerson => {
      const person = {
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
        blocked: blocked.has(account.id) || !account.enabled,
        you: account.id === callerId,
      } as const;
      const flags = flagsFor(person, {
        lists: listCounts.get(account.id) ?? 0,
        items: mostItems.of(account.id),
        members: mostMembers.of(account.id),
      });
      return { ...person, flags };
    })
    .sort((a, b) => Number(needsLook(b)) - Number(needsLook(a)) || b.signedUpAt - a.signedUpAt);
}

const needsLook = (person: AdminPerson): boolean => person.blocked || person.flags.length > 0;

/** The most of something on any one of a person's lists. */
class Most {
  private readonly most = new Map<string, number>();
  see(who: unknown, n: number): void {
    if (typeof who === 'string') this.most.set(who, Math.max(n, this.most.get(who) ?? 0));
  }
  of(who: string): number {
    return this.most.get(who) ?? 0;
  }
}

function flagsFor(
  person: Omit<AdminPerson, 'flags'>,
  most: { lists: number; items: number; members: number },
): string[] {
  const near = (n: number, limit: number) => n >= Math.ceil(limit * NEAR);
  const flags: string[] = [];
  if (near(most.lists, MAX_LISTS))
    flags.push(`Near the list limit (${String(most.lists)} of ${String(MAX_LISTS)})`);
  if (near(most.items, MAX_ACTIVE))
    flags.push(
      `A list of theirs is near the item limit (${String(most.items)} of ${String(MAX_ACTIVE)})`,
    );
  if (near(most.members, MAX_MEMBERS))
    flags.push(
      `A list of theirs is near the member limit (${String(most.members)} of ${String(MAX_MEMBERS)})`,
    );
  if (near(person.photosThisHour, UPLOADS_PER_HOUR))
    flags.push(
      `Near the photo limit (${String(person.photosThisHour)} of ${String(UPLOADS_PER_HOUR)} this hour)`,
    );
  // Asking for a few codes is ordinary, so only reaching the limit counts.
  if (person.codesThisHour >= MAX_SIGN_INS_AN_HOUR)
    flags.push(`At the sign-in code limit (${String(person.codesThisHour)} this hour)`);
  if (person.errorReportsToday >= REPORTS_FLAGGED)
    flags.push(`${String(person.errorReportsToday)} error reports today`);
  return flags;
}

/** One person's photos, for checking someone who seems to misuse the app. */
export interface AdminPhotos {
  email: string;
  photos: { photoId: string; url: string }[];
}

/**
 * Links, good for 15 minutes, to every photo this person put on an item, and nothing else about
 * the item or its list. Each look is noted in the admin log.
 */
export async function adminPhotos(
  db: Db,
  photos: Photos,
  directory: Directory,
  userId: string,
  now: number,
): Promise<AdminPhotos> {
  const account = (await directory.accounts()).find(({ id }) => id === userId);
  if (!account) throw new UserError('PERSON_NOT_FOUND');
  const live = (row: Row) => typeof row.expiresAt !== 'number' || row.expiresAt * 1000 > now;
  const theirs = (await scanAll(db)).flatMap((row) => {
    const sk = String(row.sk);
    if (!sk.startsWith('ITEM#') || row.deleted === true || !live(row)) return [];
    const fields = row.fields as
      { photo?: { value?: unknown; stamp?: { by?: unknown } } } | undefined;
    const photo = fields?.photo;
    if (typeof photo?.value !== 'string' || photo.stamp?.by !== userId) return [];
    const listId = String(row.pk).slice('LIST#'.length);
    return [
      { name: photoName(listId, sk.slice('ITEM#'.length), photo.value), photoId: photo.value },
    ];
  });
  await noteAdminAction(db, 'Viewed photos', account.email, now);
  return {
    email: account.email,
    photos: await Promise.all(
      theirs.map(async ({ name, photoId }) => ({ photoId, url: await photos.viewUrl(name) })),
    ),
  };
}

/** Not deleted, and not checked off. */
function isActive(row: Row): boolean {
  const fields = row.fields as { checked?: { value?: unknown } } | undefined;
  return row.deleted !== true && fields?.checked?.value !== true;
}

const hourOf = (sk: string): number => Number(sk.slice(sk.indexOf('#') + 1));
