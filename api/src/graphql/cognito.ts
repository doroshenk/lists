import {
  AdminDeleteUserCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';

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
