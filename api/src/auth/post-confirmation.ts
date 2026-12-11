import {
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PostConfirmationTriggerEvent } from 'aws-lambda';
import { randomPassword } from './random-password';

interface Cognito {
  send(command: AdminSetUserPasswordCommand): Promise<unknown>;
}

/**
 * Post-confirmation trigger. Anyone can start a sign-up for any address and choose a password,
 * but only the owner of the inbox can confirm it with the emailed code. Once it is confirmed,
 * whatever password was chosen is replaced, so it can never be used to sign in.
 */
export const makePostConfirmation =
  (cognito: Cognito) =>
  async (event: PostConfirmationTriggerEvent): Promise<PostConfirmationTriggerEvent> => {
    if (event.triggerSource !== 'PostConfirmation_ConfirmSignUp') return event;

    await cognito.send(
      new AdminSetUserPasswordCommand({
        UserPoolId: event.userPoolId,
        Username: event.userName,
        Password: randomPassword(),
        Permanent: true,
      }),
    );
    return event;
  };

export const handler = makePostConfirmation(new CognitoIdentityProviderClient({}));
