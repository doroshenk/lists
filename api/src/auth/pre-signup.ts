import { randomBytes } from 'node:crypto';
import {
  AdminCreateUserCommand,
  AdminLinkProviderForUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  type ListUsersCommandOutput,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PreSignUpTriggerEvent } from 'aws-lambda';

/**
 * Thrown after a first Google sign-in has been linked. Cognito still tries to create a separate
 * Google user in the same request, so that request has to fail; the app sees this text in the
 * redirect's error_description and starts Google sign-in again, which then signs in to the
 * linked account.
 */
export const LINKED_RETRY = 'LINKED_RETRY';

interface Cognito {
  send(command: ListUsersCommand): Promise<Partial<ListUsersCommandOutput>>;
  send(command: AdminCreateUserCommand): Promise<{ User?: { Username?: string } }>;
  send(command: AdminSetUserPasswordCommand | AdminLinkProviderForUserCommand): Promise<unknown>;
}

/**
 * Pre-signup trigger. Each person has one account, an email account, whichever way they sign in.
 * The first time someone signs in with Google, their Google identity is linked to the email
 * account with the same verified address, which is created first if they have none. Signing in
 * with a code later then reaches the same lists.
 */
export const makePreSignUp =
  (cognito: Cognito) =>
  async (event: PreSignUpTriggerEvent): Promise<PreSignUpTriggerEvent> => {
    if (event.triggerSource !== 'PreSignUp_ExternalProvider') return event;

    const { email, email_verified: emailVerified } = event.request.userAttributes;
    if (!email || emailVerified !== 'true')
      throw new Error('Sign in with a Google account that has a verified email');
    // The address goes into a quoted search filter, so it must not be able to close the quotes.
    if (/["\\]/.test(email)) throw new Error('This email address is not supported');

    const separator = event.userName.indexOf('_');
    if (separator < 1) throw new Error(`Unexpected federated user name: ${event.userName}`);
    const googleId = event.userName.slice(separator + 1);
    const { userPoolId } = event;

    const found = await cognito.send(
      new ListUsersCommand({ UserPoolId: userPoolId, Filter: `email = "${email}"` }),
    );
    const native = found.Users?.find((u) => u.UserStatus !== 'EXTERNAL_PROVIDER')?.Username;
    const destination = native ?? (await createEmailAccount(cognito, userPoolId, email));

    await cognito.send(
      new AdminLinkProviderForUserCommand({
        UserPoolId: userPoolId,
        DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: destination },
        SourceUser: {
          ProviderName: 'Google',
          ProviderAttributeName: 'Cognito_Subject',
          ProviderAttributeValue: googleId,
        },
      }),
    );
    throw new Error(LINKED_RETRY);
  };

async function createEmailAccount(
  cognito: Cognito,
  userPoolId: string,
  email: string,
): Promise<string> {
  const created = await cognito.send(
    new AdminCreateUserCommand({
      UserPoolId: userPoolId,
      Username: email,
      UserAttributes: [
        { Name: 'email', Value: email },
        { Name: 'email_verified', Value: 'true' },
      ],
      MessageAction: 'SUPPRESS',
    }),
  );
  const username = created.User?.Username;
  if (!username) throw new Error('Cognito did not return the new user');

  // People sign in with Google or an emailed code, never a password. Cognito still wants one to
  // confirm the account, so it gets a long random one that is never stored or shown.
  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: userPoolId,
      Username: username,
      Password: `${randomBytes(32).toString('base64url')}Aa1!`,
      Permanent: true,
    }),
  );
  return username;
}

export const handler = makePreSignUp(new CognitoIdentityProviderClient({}));
