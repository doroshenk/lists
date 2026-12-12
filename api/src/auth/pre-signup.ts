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
    if (event.triggerSource === 'PreSignUp_SignUp') {
      // The search below only finds an exact match, so addresses must be stored in lower case.
      // The app sends them that way; this stops anything else from slipping through.
      const { email } = event.request.userAttributes;
      if (!email) throw new Error('Sign up with an email address');
      if (email !== tidy(email)) throw new Error('Use a lower case email address');
      // Anyone can start a sign-up for someone else's address and set a password on it. Signing
      // in with a code would confirm that account and leave the stranger's password working, so
      // an unfinished one is deleted and this sign-up takes its place. Then an address that
      // already has an account always means a finished one, which the app signs in to instead.
      const natives = await nativeUsers(cognito, event.userPoolId, email);
      await deleteUnfinished(cognito, event.userPoolId, natives);
      return event;
    }
    if (event.triggerSource !== 'PreSignUp_ExternalProvider') return event;

    const { email_verified: emailVerified } = event.request.userAttributes;
    // Cognito compares addresses exactly, so every account is kept under its lower-case address.
    const email = tidy(event.request.userAttributes.email);
    if (!email || emailVerified !== 'true')
      throw new Error('Sign in with a Google account that has a verified email');

    const separator = event.userName.indexOf('_');
    if (separator < 1) throw new Error(`Unexpected federated user name: ${event.userName}`);
    const googleId = event.userName.slice(separator + 1);
    const { userPoolId } = event;

    const natives = await nativeUsers(cognito, userPoolId, email);
    let destination = natives.find(ownsInbox)?.Username;
    if (!destination) {
      // Never delete a finished account: it may be a real person's, with lists of its own.
      if (!natives.every(isUnfinished))
        throw new Error('There is already an account with this email. Sign in with a code instead');
      // Anyone can start a sign-up for someone else's address and set a password on it, but
      // cannot finish it without the emailed code. Such a sign-up is replaced, never linked.
      await deleteUnfinished(cognito, userPoolId, natives);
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

/** The email accounts, finished or not, with this address. */
async function nativeUsers(cognito: Cognito, userPoolId: string, email: string) {
  // The address goes into a quoted search filter, so it must not be able to close the quotes.
  if (/["\\]/.test(email)) throw new Error('This email address is not supported');
  const found = await cognito.send(
    new ListUsersCommand({ UserPoolId: userPoolId, Filter: `email = "${email}"` }),
  );
  return (found.Users ?? []).filter((u) => u.UserStatus !== 'EXTERNAL_PROVIDER');
}

async function deleteUnfinished(cognito: Cognito, userPoolId: string, users: UserType[]) {
  for (const user of users)
    if (isUnfinished(user) && user.Username)
      await cognito.send(
        new AdminDeleteUserCommand({ UserPoolId: userPoolId, Username: user.Username }),
      );
}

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

const tidy = (email: string | undefined): string | undefined => email?.trim().toLowerCase();

/**
 * A sign-up whose code was never entered, or an account this trigger created but failed to finish
 * setting up. Nobody has ever signed in to either.
 */
const isUnfinished = (user: UserType): boolean =>
  user.UserStatus === 'UNCONFIRMED' || user.UserStatus === 'FORCE_CHANGE_PASSWORD';

/** A confirmed account whose address has been verified: its owner has proved they read it. */
const ownsInbox = (user: UserType): boolean =>
  user.UserStatus === 'CONFIRMED' &&
  user.Attributes?.some((a) => a.Name === 'email_verified' && a.Value === 'true') === true;

export const handler = makePreSignUp(new CognitoIdentityProviderClient({}));
