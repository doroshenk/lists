import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { allow } from './access';
import type { Db } from './db';
import { UserError } from './errors';
import {
  acceptInvite,
  createInvite,
  declineInvite,
  listPendingInvites,
  readInvite,
  revokeInvite,
} from './invites';
import {
  addItem,
  clearChecked,
  deleteItem,
  editItem,
  listItems,
  type ItemEdit,
  type NewItem,
} from './items';
import { createList, deleteList, listMine, renameList, setListIcon, type NewList } from './lists';
import { leaveList, removeMember, transferOwnership } from './members';
import { getMe, updateDisplayName } from './profile';

/** The parts of an AppSync request the resolvers use. */
export interface GraphqlRequest {
  info: { parentTypeName: string; fieldName: string };
  arguments: unknown;
  identity: { sub?: string } | null;
}

type Resolver = (db: Db, userId: string, args: unknown) => Promise<unknown>;

// AppSync has checked each request's arguments against api/schema.graphql before it gets here.
const resolvers = new Map<string, Resolver>([
  ['Query.me', (db, userId) => getMe(db, userId)],
  [
    'Mutation.updateDisplayName',
    (db, userId, args) =>
      updateDisplayName(db, userId, (args as { displayName: string }).displayName),
  ],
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
    'Mutation.deleteList',
    (db, userId, args) => deleteList(db, userId, (args as { listId: string }).listId),
  ],
  ['Query.items', (db, userId, args) => listItems(db, userId, (args as { listId: string }).listId)],
  ['Mutation.addItem', (db, userId, args) => addItem(db, userId, args as NewItem)],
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
    (db, userId, args) => acceptInvite(db, userId, (args as { token: string }).token),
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

/** Answers every GraphQL field. The caller is whoever Cognito says is signed in. */
export const makeHandler =
  (db: Db) =>
  async ({ info, arguments: args, identity }: GraphqlRequest): Promise<unknown> => {
    const field = `${info.parentTypeName}.${info.fieldName}`;
    try {
      if (!identity?.sub) throw new UserError('NOT_SIGNED_IN');
      const resolve = resolvers.get(field);
      if (!resolve) throw new Error('No resolver for this field');
      return await resolve(db, identity.sub, args);
    } catch (error) {
      if (error instanceof UserError) throw error;
      // The app sees the message of whatever is thrown, so keep the details in the log.
      console.error(`${field} failed`, error);
      throw new UserError('SOMETHING_WENT_WRONG');
    }
  };

export const handler = makeHandler({
  tableName: process.env.TABLE_NAME ?? '',
  client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
});
