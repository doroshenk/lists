import { DeleteCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { deleteAccount } from './account';
import type { Account, Directory } from './admin';
import { noteAdminAction } from './admin-log';
import type { Db } from './db';
import { UserError } from './errors';
import { blockedKey } from './keys';

/**
 * The account an admin means to act on, which must be someone else's. docs/plan.md has one admin,
 * and the group is filled only by hand, so no other account is protected.
 */
async function accountToActOn(
  directory: Directory,
  adminId: string,
  userId: string,
): Promise<Account> {
  if (userId === adminId) throw new UserError('NOT_YOURSELF');
  const account = (await directory.accounts()).find(({ id }) => id === userId);
  if (!account) throw new UserError('PERSON_NOT_FOUND');
  return account;
}

/**
 * Blocks someone. The row comes first, so the API refuses them from the next request, as their
 * sign-in lasts up to an hour; then Cognito turns the account off and ends its sessions. Their
 * lists stay as they are.
 */
export async function adminBlock(
  db: Db,
  directory: Directory,
  adminId: string,
  userId: string,
  now: number,
): Promise<true> {
  const account = await accountToActOn(directory, adminId, userId);
  await db.client.send(
    new PutCommand({ TableName: db.tableName, Item: { ...blockedKey(userId), at: now } }),
  );
  await directory.block(account.username);
  await noteAdminAction(db, 'Blocked', account.email, now);
  return true;
}

/** Undoes a block: Cognito first, then the row, so they are let in only once they can sign in. */
export async function adminUnblock(
  db: Db,
  directory: Directory,
  adminId: string,
  userId: string,
  now: number,
): Promise<true> {
  const account = await accountToActOn(directory, adminId, userId);
  await directory.unblock(account.username);
  await db.client.send(new DeleteCommand({ TableName: db.tableName, Key: blockedKey(userId) }));
  await noteAdminAction(db, 'Unblocked', account.email, now);
  return true;
}

/**
 * Deletes someone's account as they could themselves (docs/plan.md, "Account deletion"), once the
 * admin has typed its email to show it is the one they mean. It cannot be undone.
 */
export async function adminDelete(
  db: Db,
  directory: Directory,
  deleteUser: (username: string) => Promise<void>,
  adminId: string,
  userId: string,
  email: string,
  now: number,
): Promise<true> {
  const account = await accountToActOn(directory, adminId, userId);
  if (email.trim().toLowerCase() !== account.email.toLowerCase())
    throw new UserError('EMAIL_MISMATCH');
  // First, as a deletion cannot be repeated once it is done. One that stops half way can be, as
  // Cognito goes last; that notes it again.
  await noteAdminAction(db, 'Deleted', account.email, now);
  await removeAccount(db, directory, deleteUser, userId, account.username, now);
  return true;
}

/** Deletes an account and everything that is only its own, Cognito last so it can be retried. */
export function removeAccount(
  db: Db,
  directory: Directory,
  deleteUser: (username: string) => Promise<void>,
  userId: string,
  username: string,
  now = Date.now(),
): Promise<boolean> {
  return deleteAccount(
    db,
    userId,
    async () => {
      await directory.forgetSignIns(username);
      await deleteUser(username);
    },
    now,
  );
}
