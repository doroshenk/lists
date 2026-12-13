import {
  AdminDeleteUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminUserGlobalSignOutCommand,
  ListUsersCommand,
  type CognitoIdentityProviderClient,
  type UserType,
} from '@aws-sdk/client-cognito-identity-provider';
import { DeleteCommand, QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import type { Account, Directory } from './admin';
import type { Row } from './db';

/** Makes a function that deletes whoever has this Cognito user name. It is fine if nobody does. */
export const makeDeleteUser =
  (client: CognitoIdentityProviderClient, userPoolId: string) =>
  async (username: string): Promise<void> => {
    try {
      await client.send(new AdminDeleteUserCommand({ UserPoolId: userPoolId, Username: username }));
    } catch (error) {
      if ((error as Error).name !== 'UserNotFoundException') throw error;
    }
  };

/**
 * Makes the admin panel's view of accounts: every email account in the pool, and the sign-ins
 * table's rows. A Google sign-in is linked to an email account, and the stand-in Cognito keeps for
 * it is left out.
 */
export function makeDirectory(
  client: CognitoIdentityProviderClient,
  userPoolId: string,
  dynamo: {
    send(
      command: ScanCommand | QueryCommand | DeleteCommand,
    ): Promise<{ Items?: Row[]; LastEvaluatedKey?: Row }>;
  },
  signInsTable: string,
): Directory {
  return {
    async accounts() {
      const accounts: Account[] = [];
      let next: string | undefined;
      do {
        const page = await client.send(
          new ListUsersCommand({ UserPoolId: userPoolId, ...(next && { PaginationToken: next }) }),
        );
        for (const user of page.Users ?? []) {
          const account = accountOf(user);
          if (account) accounts.push(account);
        }
        next = page.PaginationToken;
      } while (next);
      return accounts;
    },

    async signIns() {
      const rows: Row[] = [];
      let next: Row | undefined;
      do {
        const page = await dynamo.send(
          new ScanCommand({ TableName: signInsTable, ...(next && { ExclusiveStartKey: next }) }),
        );
        rows.push(...(page.Items ?? []));
        next = page.LastEvaluatedKey;
      } while (next);
      return rows;
    },

    async forgetSignIns(username) {
      const rows: Row[] = [];
      let next: Row | undefined;
      do {
        const page = await dynamo.send(
          new QueryCommand({
            TableName: signInsTable,
            KeyConditionExpression: 'pk = :pk',
            ExpressionAttributeValues: { ':pk': `USER#${username}` },
            ...(next && { ExclusiveStartKey: next }),
          }),
        );
        rows.push(...(page.Items ?? []));
        next = page.LastEvaluatedKey;
      } while (next);
      for (const { pk, sk } of rows)
        await dynamo.send(new DeleteCommand({ TableName: signInsTable, Key: { pk, sk } }));
    },

    async block(username) {
      const user = { UserPoolId: userPoolId, Username: username };
      await client.send(new AdminDisableUserCommand(user));
      await client.send(new AdminUserGlobalSignOutCommand(user));
    },

    async unblock(username) {
      await client.send(new AdminEnableUserCommand({ UserPoolId: userPoolId, Username: username }));
    },
  };
}

function accountOf(user: UserType): Account | undefined {
  if (user.UserStatus === 'EXTERNAL_PROVIDER') return undefined;
  const attribute = (name: string) => user.Attributes?.find((a) => a.Name === name)?.Value;
  const id = attribute('sub');
  if (!user.Username || !id) return undefined;
  return {
    username: user.Username,
    id,
    email: attribute('email') ?? '',
    createdAt: user.UserCreateDate?.getTime() ?? 0,
    google: (attribute('identities') ?? '').includes('"providerName":"Google"'),
    enabled: user.Enabled !== false,
  };
}
