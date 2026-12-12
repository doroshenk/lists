import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminLinkProviderForUserCommand,
  AdminSetUserPasswordCommand,
  ListUsersCommand,
  type UserType,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PreSignUpTriggerEvent } from 'aws-lambda';
import { describe, expect, it } from 'vitest';
import { LINKED_RETRY, makePreSignUp } from './pre-signup';

interface Sent {
  name: string;
  input: Record<string, unknown>;
}

/** A stand-in for Cognito that records each call and answers ListUsers with `existing`. */
const fakeCognito = (existing: UserType[] = []) => {
  const sent: Sent[] = [];
  const client = {
    send: (command: { constructor: { name: string }; input: object }) => {
      sent.push({
        name: command.constructor.name,
        input: command.input as Record<string, unknown>,
      });
      if (command instanceof ListUsersCommand) return Promise.resolve({ Users: existing });
      if (command instanceof AdminCreateUserCommand)
        return Promise.resolve({ User: { Username: 'new-native-user' } });
      return Promise.resolve({});
    },
  };
  return { client, sent };
};

const event = (
  triggerSource: PreSignUpTriggerEvent['triggerSource'],
  userName: string,
  attributes: Record<string, string>,
): PreSignUpTriggerEvent => ({
  version: '1',
  region: 'us-east-2',
  userPoolId: 'us-east-2_pool',
  userName,
  callerContext: { awsSdkVersion: '1', clientId: 'client' },
  triggerSource,
  request: { userAttributes: attributes },
  response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
});

const google = (attributes: Record<string, string>) =>
  event('PreSignUp_ExternalProvider', 'google_1234567890', attributes);

const verified = { email: 'sam@example.com', email_verified: 'true' };
const emailVerified = [{ Name: 'email_verified', Value: 'true' }];

describe('pre-signup', () => {
  it('lets an email sign-up through when nobody has the address', async () => {
    const { client, sent } = fakeCognito();
    const signUp = event('PreSignUp_SignUp', 'sam@example.com', { email: 'sam@example.com' });

    await expect(makePreSignUp(client)(signUp)).resolves.toBe(signUp);
    expect(sent).toEqual([
      {
        name: ListUsersCommand.name,
        input: { UserPoolId: 'us-east-2_pool', Filter: 'email = "sam@example.com"' },
      },
    ]);
  });

  it('replaces sign-ups nobody finished with the same address, and leaves the rest alone', async () => {
    // Anyone can start a sign-up for someone else's address and set a password on it. Signing in
    // with a code would confirm that account and leave the stranger's password working, so it is
    // deleted and the real owner's sign-up starts afresh.
    const { client, sent } = fakeCognito([
      { Username: 'squatter', UserStatus: 'UNCONFIRMED' },
      { Username: 'half-made', UserStatus: 'FORCE_CHANGE_PASSWORD' },
      { UserStatus: 'UNCONFIRMED' },
      { Username: 'google_999', UserStatus: 'EXTERNAL_PROVIDER' },
    ]);
    const signUp = event('PreSignUp_SignUp', 'sam@example.com', { email: 'sam@example.com' });

    await expect(makePreSignUp(client)(signUp)).resolves.toBe(signUp);
    expect(sent.slice(1)).toEqual([
      {
        name: AdminDeleteUserCommand.name,
        input: { UserPoolId: 'us-east-2_pool', Username: 'squatter' },
      },
      {
        name: AdminDeleteUserCommand.name,
        input: { UserPoolId: 'us-east-2_pool', Username: 'half-made' },
      },
    ]);
  });

  it('never deletes a finished account when someone signs up with its address', async () => {
    const { client, sent } = fakeCognito([
      { Username: 'native-sam', UserStatus: 'CONFIRMED', Attributes: emailVerified },
      { Username: 'reset', UserStatus: 'RESET_REQUIRED' },
    ]);
    const signUp = event('PreSignUp_SignUp', 'sam@example.com', { email: 'sam@example.com' });

    await expect(makePreSignUp(client)(signUp)).resolves.toBe(signUp);
    expect(sent.map((s) => s.name)).toEqual([ListUsersCommand.name]);
  });

  it('refuses an email sign-up with no address', async () => {
    const { client, sent } = fakeCognito();

    await expect(makePreSignUp(client)(event('PreSignUp_SignUp', 'x', {}))).rejects.toThrow(
      'Sign up with an email address',
    );
    expect(sent).toEqual([]);
  });

  it('refuses an email sign-up whose address could close the search quotes', async () => {
    const { client, sent } = fakeCognito();

    await expect(
      makePreSignUp(client)(event('PreSignUp_SignUp', 'x', { email: 'a"b@example.com' })),
    ).rejects.toThrow(/not supported/);
    expect(sent).toEqual([]);
  });

  it.each(['Sam@example.com', ' sam@example.com'])(
    'refuses an email sign-up whose address is not already tidy and lower case (%j)',
    async (email) => {
      // Google sign-ins look accounts up by an exact match on the lower-case address.
      const { client, sent } = fakeCognito();

      await expect(
        makePreSignUp(client)(event('PreSignUp_SignUp', 'some-id', { email })),
      ).rejects.toThrow(/lower case/);
      expect(sent).toEqual([]);
    },
  );

  it('lets through the user it creates itself', async () => {
    const { client, sent } = fakeCognito();
    const created = event('PreSignUp_AdminCreateUser', 'sam@example.com', verified);

    await expect(makePreSignUp(client)(created)).resolves.toBe(created);
    expect(sent).toEqual([]);
  });

  it('links Google to the existing email account with the same verified address', async () => {
    const { client, sent } = fakeCognito([
      { Username: 'native-sam', UserStatus: 'CONFIRMED', Attributes: emailVerified },
      { Username: 'google_999', UserStatus: 'EXTERNAL_PROVIDER' },
    ]);

    await expect(makePreSignUp(client)(google(verified))).rejects.toThrow(LINKED_RETRY);
    expect(sent.map((s) => s.name)).toEqual([
      ListUsersCommand.name,
      AdminLinkProviderForUserCommand.name,
    ]);
    expect(sent[0]?.input).toEqual({
      UserPoolId: 'us-east-2_pool',
      Filter: 'email = "sam@example.com"',
    });
    expect(sent[1]?.input).toEqual({
      UserPoolId: 'us-east-2_pool',
      DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: 'native-sam' },
      SourceUser: {
        ProviderName: 'Google',
        ProviderAttributeName: 'Cognito_Subject',
        ProviderAttributeValue: '1234567890',
      },
    });
  });

  it('gives a new Google user an email account too, so codes work for them later', async () => {
    const { client, sent } = fakeCognito();

    await expect(makePreSignUp(client)(google(verified))).rejects.toThrow(LINKED_RETRY);
    expect(sent.map((s) => s.name)).toEqual([
      ListUsersCommand.name,
      AdminCreateUserCommand.name,
      AdminSetUserPasswordCommand.name,
      AdminLinkProviderForUserCommand.name,
    ]);
    expect(sent[1]?.input).toEqual({
      UserPoolId: 'us-east-2_pool',
      Username: 'sam@example.com',
      UserAttributes: [
        { Name: 'email', Value: 'sam@example.com' },
        { Name: 'email_verified', Value: 'true' },
      ],
      MessageAction: 'SUPPRESS',
    });
    // Nobody is told this password: it only moves the account out of "change password".
    expect(sent[2]?.input).toMatchObject({ Username: 'new-native-user', Permanent: true });
    expect(String(sent[2]?.input.Password)).toMatch(/^.{40,}$/);
    expect(sent[3]?.input).toMatchObject({
      DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: 'new-native-user' },
    });
  });

  it('makes a fresh password each time', async () => {
    const first = fakeCognito();
    const second = fakeCognito();
    await makePreSignUp(first.client)(google(verified)).catch(() => undefined);
    await makePreSignUp(second.client)(google(verified)).catch(() => undefined);

    expect(first.sent[2]?.input.Password).not.toEqual(second.sent[2]?.input.Password);
  });

  it.each([
    [{ email: 'sam@example.com', email_verified: 'false' }],
    [{ email: 'sam@example.com' }],
    [{ email_verified: 'true' }],
  ])('refuses a Google account without a verified email (%j)', async (attributes) => {
    const { client, sent } = fakeCognito();

    await expect(makePreSignUp(client)(google(attributes))).rejects.toThrow(/verified email/);
    expect(sent).toEqual([]);
  });

  it.each(['sam"@example.com', 'sam\\@example.com'])(
    'refuses an address that could break the user search (%s)',
    async (email) => {
      const { client, sent } = fakeCognito();

      await expect(
        makePreSignUp(client)(google({ email, email_verified: 'true' })),
      ).rejects.toThrow(/email/);
      expect(sent).toEqual([]);
    },
  );

  it('refuses a federated user name it cannot read', async () => {
    const { client } = fakeCognito();
    const odd = event('PreSignUp_ExternalProvider', 'nounderscore', verified);

    await expect(makePreSignUp(client)(odd)).rejects.toThrow(/user name/);
  });

  it('stops if Cognito does not say which account it created', async () => {
    const client = {
      send: (command: object) =>
        Promise.resolve(command instanceof ListUsersCommand ? { Users: [] } : { User: {} }),
    };

    await expect(makePreSignUp(client)(google(verified))).rejects.toThrow(/new user/);
  });

  it.each<[UserType['UserStatus'], UserType['Attributes']]>([
    ['UNCONFIRMED', []],
    ['UNCONFIRMED', emailVerified],
    // What is left if this trigger fails halfway through creating an account.
    ['FORCE_CHANGE_PASSWORD', emailVerified],
  ])(
    'replaces a sign-up nobody finished instead of linking Google to it (%s, %j)',
    async (status, attributes) => {
      // Anyone can start a sign-up for someone else's address and set a password on it. Linking
      // Google to that account would let them in as the real owner once the owner signs in.
      const { client, sent } = fakeCognito([
        { Username: 'squatter', UserStatus: status, Attributes: attributes },
      ]);

      await expect(makePreSignUp(client)(google(verified))).rejects.toThrow(LINKED_RETRY);
      expect(sent.map((s) => s.name)).toEqual([
        ListUsersCommand.name,
        AdminDeleteUserCommand.name,
        AdminCreateUserCommand.name,
        AdminSetUserPasswordCommand.name,
        AdminLinkProviderForUserCommand.name,
      ]);
      expect(sent[1]?.input).toEqual({ UserPoolId: 'us-east-2_pool', Username: 'squatter' });
      expect(sent[4]?.input).toMatchObject({
        DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: 'new-native-user' },
      });
    },
  );

  it.each<[UserType['UserStatus'], UserType['Attributes']]>([
    ['CONFIRMED', [{ Name: 'email_verified', Value: 'false' }]],
    ['CONFIRMED', []],
    ['RESET_REQUIRED', emailVerified],
    [undefined, emailVerified],
  ])(
    'refuses Google, and deletes nothing, when a finished account is not verified (%s, %j)',
    async (status, attributes) => {
      // It may be a real person's account, and deleting it would lose their lists.
      const { client, sent } = fakeCognito([
        { Username: 'squatter', UserStatus: 'UNCONFIRMED' },
        { Username: 'native-sam', UserStatus: status, Attributes: attributes },
      ]);

      await expect(makePreSignUp(client)(google(verified))).rejects.toThrow(/already an account/);
      expect(sent.map((s) => s.name)).toEqual([ListUsersCommand.name]);
    },
  );

  it('creates the email account when Cognito returns no user list at all', async () => {
    const sent: string[] = [];
    const client = {
      send: (command: { constructor: { name: string } }) => {
        sent.push(command.constructor.name);
        if (command instanceof AdminCreateUserCommand)
          return Promise.resolve({ User: { Username: 'new' } });
        return Promise.resolve({});
      },
    };

    await expect(makePreSignUp(client)(google(verified))).rejects.toThrow(LINKED_RETRY);
    expect(sent).toContain(AdminCreateUserCommand.name);
  });

  it('skips an unproven account that has no user name', async () => {
    const { client, sent } = fakeCognito([{ UserStatus: 'UNCONFIRMED' }]);

    await expect(makePreSignUp(client)(google(verified))).rejects.toThrow(LINKED_RETRY);
    expect(sent.map((s) => s.name)).not.toContain(AdminDeleteUserCommand.name);
  });

  it('finds and creates accounts by the address in lower case, whatever case Google sends', async () => {
    const { client, sent } = fakeCognito();

    await makePreSignUp(client)(
      google({ email: ' Sam@Example.COM ', email_verified: 'true' }),
    ).catch(() => undefined);
    expect(sent[0]?.input).toMatchObject({ Filter: 'email = "sam@example.com"' });
    expect(sent[1]?.input).toMatchObject({
      Username: 'sam@example.com',
      UserAttributes: [
        { Name: 'email', Value: 'sam@example.com' },
        { Name: 'email_verified', Value: 'true' },
      ],
    });
  });
});
