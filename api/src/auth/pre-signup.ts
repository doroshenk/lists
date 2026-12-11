import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminLinkProviderForUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  type ListUsersCommandOutput,
  type UserType,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PreSignUpTriggerEvent } from 'aws-lambda';
import { randomPassword } from './random-password';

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
  send(
    command: AdminSetUserPasswordCommand | AdminLinkProviderForUserCommand | AdminDeleteUserCommand,
  ): Promise<unknown>;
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

    const { email_verified: emailVerified } = event.request.userAttributes;
    // Cognito compares addresses exactly, so every account is kept under its lower-case address.
    const email = event.request.userAttributes.email?.trim().toLowerCase();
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
    const natives = (found.Users ?? []).filter((u) => u.UserStatus !== 'EXTERNAL_PROVIDER');
    let destination = natives.find(ownsInbox)?.Username;
    if (!destination) {
      // Anyone can start a sign-up for someone else's address and set a password on it, but
      // cannot confirm it without the emailed code. Such an account is replaced, never linked.
      for (const unproven of natives)
        if (unproven.Username)
          await cognito.send(
            new AdminDeleteUserCommand({ UserPoolId: userPoolId, Username: unproven.Username }),
          );
      destination = await createEmailAccount(cognito, userPoolId, email);
    }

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

  // Setting a password is what moves the account out of "must change password" into confirmed.
  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: userPoolId,
      Username: username,
      Password: randomPassword(),
      Permanent: true,
    }),
  );
  return username;
}

/** A confirmed account whose address has been verified: its owner has proved they read it. */
const ownsInbox = (user: UserType): boolean =>
  user.UserStatus === 'CONFIRMED' &&
  user.Attributes?.some((a) => a.Name === 'email_verified' && a.Value === 'true') === true;

export const handler = makePreSignUp(new CognitoIdentityProviderClient({}));
