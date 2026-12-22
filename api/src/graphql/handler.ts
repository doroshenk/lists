import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { S3Client } from '@aws-sdk/client-s3';
import { SQSClient } from '@aws-sdk/client-sqs';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { noteAdd } from '../push/adds';
import { QUIET_SECONDS, type PushMessage } from '../push/messages';
import { makeTell } from '../push/tell';
import { allow } from './access';
import { makeNoteActive } from './activity';
import { ADMIN_FIELDS, adminPeople, adminPhotos, requireAdmin, type Directory } from './admin';
import { adminBlock, adminDelete, adminUnblock, removeAccount } from './admin-actions';
import { adminLog } from './admin-log';
import { type ErrorReport, reportError } from './client-errors';
import { makeDeleteUser, makeDirectory } from './cognito';
import type { Db } from './db';
import { UserError } from './errors';
import { blockedKey, deletedKey } from './keys';
import {
  acceptInvite,
  createInvite,
  declineInvite,
  listPendingInvites,
  readInvite,
  revokeInvite,
} from './invites';
import { photoUrls, setItemPhoto, startPhotoUpload, type PhotoEdit } from './item-photo';
import {
  addItem,
  clearChecked,
  deleteItem,
  editItem,
  listItems,
  type ItemEdit,
  type NewItem,
} from './items';
import {
  createList,
  deleteList,
  listMine,
  renameList,
  setListIcon,
  setListTheme,
  setListMuted,
  type NewList,
} from './lists';
import { leaveList, removeMember, transferOwnership } from './members';
import { s3Photos, type Photos } from './photos';
import { getMe, updateDisplayName } from './profile';
import { removePushSubscription, savePushSubscription, type PushSubscription } from './push';

/** The parts of an AppSync request the resolvers use. */
export interface GraphqlRequest {
  info: { parentTypeName: string; fieldName: string };
  arguments: unknown;
  identity: { sub?: string; username?: string; groups?: string[] | null } | null;
}

/** What the API uses besides the table. */
export interface Backend {
  photos: Photos;
  /** The public key push notifications are signed with. */
  pushKey: string;
  /** Has people sent push notifications, after a while if need be. */
  tell: (message: PushMessage, afterSeconds?: number) => Promise<void>;
  /** Stops someone signing in, for good. */
  deleteUser: (username: string) => Promise<void>;
  /** Every account, for the admin panel. */
  directory: Directory;
}

type Resolver = (
  db: Db,
  userId: string,
  args: unknown,
  backend: Backend,
  username: string | undefined,
) => Promise<unknown>;

// AppSync has checked each request's arguments against api/schema.graphql before it gets here.
const resolvers = new Map<string, Resolver>([
  ['Query.me', (db, userId) => getMe(db, userId)],
  [
    'Query.adminPeople',
    (db, userId, _args, { directory }) => adminPeople(db, directory, Date.now(), userId),
  ],
  [
    'Query.adminPhotos',
    (db, _userId, args, { photos, directory }) =>
      adminPhotos(db, photos, directory, (args as { userId: string }).userId, Date.now()),
  ],
  ['Query.adminLog', (db) => adminLog(db, Date.now())],
  [
    'Mutation.adminBlock',
    (db, adminId, args, { directory }) =>
      adminBlock(db, directory, adminId, (args as { userId: string }).userId, Date.now()),
  ],
  [
    'Mutation.adminUnblock',
    (db, adminId, args, { directory }) =>
      adminUnblock(db, directory, adminId, (args as { userId: string }).userId, Date.now()),
  ],
  [
    'Mutation.adminDelete',
    (db, adminId, args, { directory, deleteUser }) => {
      const { userId, email } = args as { userId: string; email: string };
      return adminDelete(db, directory, deleteUser, adminId, userId, email, Date.now());
    },
  ],
  [
    'Mutation.updateDisplayName',
    (db, userId, args) =>
      updateDisplayName(db, userId, (args as { displayName: string }).displayName),
  ],
  [
    'Mutation.deleteAccount',
    (db, userId, _, { deleteUser, directory }, username) => {
      if (!username) throw new Error('No user name');
      return removeAccount(db, directory, deleteUser, userId, username);
    },
  ],
  ['Mutation.reportError', (db, userId, args) => reportError(db, userId, args as ErrorReport)],
  ['Query.lists', (db, userId) => listMine(db, userId)],
  ['Mutation.createList', (db, userId, args) => createList(db, userId, args as NewList)],
  [
    'Mutation.renameList',
    (db, userId, args) => {
      const { listId, name } = args as { listId: string; name: string };
      return renameList(db, userId, listId, name);
    },
  ],
  [
    'Mutation.setListIcon',
    (db, userId, args) => {
      const { listId, icon } = args as { listId: string; icon: string };
      return setListIcon(db, userId, listId, icon);
    },
  ],
  [
    'Mutation.setListTheme',
    (db, userId, args) => {
      const { listId, theme } = args as { listId: string; theme?: string | null };
      return setListTheme(db, userId, listId, theme ?? null);
    },
  ],
  [
    'Mutation.setListMuted',
    (db, userId, args) => {
      const { listId, muted } = args as { listId: string; muted: boolean };
      return setListMuted(db, userId, listId, muted);
    },
  ],
  [
    'Mutation.deleteList',
    (db, userId, args) => deleteList(db, userId, (args as { listId: string }).listId),
  ],
  ['Query.items', (db, userId, args) => listItems(db, userId, (args as { listId: string }).listId)],
  [
    'Mutation.addItem',
    (db, userId, args, { tell }) => {
      const item = args as NewItem;
      return addItem(db, userId, item, () =>
        quietly(async () => {
          const at = Date.now();
          // First, because noting it makes the messages about earlier ones do nothing.
          await tell({ kind: 'added', listId: item.listId, at }, QUIET_SECONDS);
          await noteAdd(db, item.listId, userId, at);
        }),
      );
    },
  ],
  ['Mutation.editItem', (db, userId, args) => editItem(db, userId, args as ItemEdit)],
  [
    'Mutation.deleteItem',
    (db, userId, args) => deleteItem(db, userId, args as { listId: string; itemId: string }),
  ],
  [
    'Mutation.clearChecked',
    (db, userId, args) => clearChecked(db, userId, args as { listId: string; itemIds: string[] }),
  ],
  [
    'Mutation.startPhotoUpload',
    (db, userId, args, { photos }) =>
      startPhotoUpload(db, photos, userId, (args as { listId: string }).listId),
  ],
  [
    'Query.photoUrls',
    (db, userId, args, { photos }) =>
      photoUrls(db, photos, userId, (args as { listId: string }).listId),
  ],
  [
    'Mutation.setItemPhoto',
    (db, userId, args, { photos }) => setItemPhoto(db, photos, userId, args as PhotoEdit),
  ],
  ['Query.pushKey', (_db, _userId, _args, { pushKey }) => Promise.resolve(pushKey)],
  [
    'Mutation.savePushSubscription',
    (db, userId, args) => savePushSubscription(db, userId, args as PushSubscription),
  ],
  [
    'Mutation.removePushSubscription',
    (db, userId, args) =>
      removePushSubscription(db, userId, (args as { endpoint: string }).endpoint),
  ],
  [
    'Query.invites',
    (db, userId, args) => listPendingInvites(db, userId, (args as { listId: string }).listId),
  ],
  [
    'Mutation.createInvite',
    (db, userId, args) => createInvite(db, userId, (args as { listId: string }).listId),
  ],
  ['Query.invite', (db, userId, args) => readInvite(db, userId, (args as { token: string }).token)],
  [
    'Mutation.acceptInvite',
    async (db, userId, args, { tell }) => {
      const list = await acceptInvite(db, userId, (args as { token: string }).token);
      await quietly(() => tell({ kind: 'joined', listId: list.id, userId }));
      return list;
    },
  ],
  [
    'Mutation.declineInvite',
    (db, userId, args) => declineInvite(db, userId, (args as { token: string }).token),
  ],
  [
    'Mutation.removeMember',
    (db, userId, args) => removeMember(db, userId, args as { listId: string; memberId: string }),
  ],
  [
    'Mutation.leaveList',
    (db, userId, args) => leaveList(db, userId, (args as { listId: string }).listId),
  ],
  [
    'Mutation.transferOwnership',
    (db, userId, args) =>
      transferOwnership(db, userId, args as { listId: string; memberId: string }),
  ],
  [
    'Subscription.listChanged',
    async (db, userId, args) => {
      await allow(db, userId, (args as { listId: string }).listId);
      return null;
    },
  ],
  [
    'Subscription.myListsChanged',
    (_, userId, args) =>
      (args as { userId: string }).userId === userId
        ? Promise.resolve(null)
        : Promise.reject(new UserError('NOT_ALLOWED')),
  ],
  [
    'Mutation.revokeInvite',
    (db, userId, args) => revokeInvite(db, userId, args as { listId: string; inviteId: string }),
  ],
]);

/**
 * Refuses everything from someone an admin has blocked, and changes from someone whose account is
 * deleted. Neither ends a sign-in, which lasts an hour, and changes from a deleted account could
 * make rows for someone who no longer exists.
 *
 * This is checked before the change, not with it, so a change already past here when the account
 * is deleted can still land. Deleting it looks again for lists they are on before it finishes,
 * which catches most of those; one that lands later leaves a row behind. That needs the same
 * person to change something within a moment of deleting their own account, so it is accepted.
 */
async function refuseIfBarred(db: Db, userId: string, checkDeleted: boolean): Promise<void> {
  // Single reads, as a batch read can hand keys back unread, and this must not fail open.
  const keys = checkDeleted ? [blockedKey(userId), deletedKey(userId)] : [blockedKey(userId)];
  const rows = await Promise.all(
    keys.map((Key) =>
      db.client.send(new GetCommand({ TableName: db.tableName, Key, ConsistentRead: true })),
    ),
  );
  const found = new Set(rows.flatMap(({ Item }) => (Item ? [String(Item.sk)] : [])));
  // An admin blocked them. Their sign-in lasts up to an hour after Cognito ends it.
  if (found.has('BLOCKED')) throw new UserError('ACCOUNT_BLOCKED');
  if (found.has('DELETED')) throw new UserError('ACCOUNT_DELETED');
}

/** The refusals for reaching a per-person limit (docs/plan.md, "Per-user limits"). */
const LIMITS = new Set([
  'TOO_MANY_LISTS',
  'TOO_MANY_ITEMS',
  'TOO_MANY_MEMBERS',
  'TOO_MANY_UPLOADS',
]);

/** Does something that is not worth failing a request over. */
async function quietly(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error('Could not ask for push notifications', error);
  }
}

/** Answers every GraphQL field. The caller is whoever Cognito says is signed in. */
export const makeHandler = (db: Db, backend: Backend) => {
  const noteActive = makeNoteActive();
  return async ({ info, arguments: args, identity }: GraphqlRequest): Promise<unknown> => {
    const field = `${info.parentTypeName}.${info.fieldName}`;
    try {
      if (!identity?.sub) throw new UserError('NOT_SIGNED_IN');
      const resolve = resolvers.get(field);
      if (!resolve) throw new Error('No resolver for this field');
      if (ADMIN_FIELDS.has(field)) requireAdmin(identity.groups);
      // Someone blocked may still delete their own account, and deleting it again is allowed.
      if (field !== 'Mutation.deleteAccount')
        await refuseIfBarred(db, identity.sub, info.parentTypeName === 'Mutation');
      const answer = await resolve(db, identity.sub, args, backend, identity.username);
      // For the admin panel. Not after deleting an account, which would leave a row behind.
      if (field !== 'Mutation.deleteAccount') await noteActive(db, identity.sub);
      return answer;
    } catch (error) {
      if (error instanceof UserError) {
        // For the alarm when anyone reaches a limit, and to see who in the log.
        if (LIMITS.has(error.message))
          console.log(
            `LIMIT_REACHED ${JSON.stringify({ limit: error.message, user: identity?.sub })}`,
          );
        throw error;
      }
      // The app sees the message of whatever is thrown, so keep the details in the log.
      console.error(`${field} failed`, error);
      throw new UserError('SOMETHING_WENT_WRONG');
    }
  };
};

const cognito = new CognitoIdentityProviderClient({});
const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export const handler = makeHandler(
  { tableName: process.env.TABLE_NAME ?? '', client: dynamo },
  {
    photos: s3Photos(new S3Client({}), process.env.PHOTO_BUCKET ?? ''),
    pushKey: process.env.PUSH_KEY ?? '',
    deleteUser: makeDeleteUser(cognito, process.env.USER_POOL_ID ?? ''),
    directory: makeDirectory(
      cognito,
      process.env.USER_POOL_ID ?? '',
      dynamo,
      process.env.SIGN_INS_TABLE ?? '',
    ),
    tell: makeTell(new SQSClient({}), process.env.PUSH_QUEUE_URL ?? ''),
  },
);
