import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { Db } from './db';
import { UserError } from './errors';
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
