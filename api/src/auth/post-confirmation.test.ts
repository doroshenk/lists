import { AdminSetUserPasswordCommand } from '@aws-sdk/client-cognito-identity-provider';
import type { PostConfirmationTriggerEvent } from 'aws-lambda';
import { describe, expect, it } from 'vitest';
import { makePostConfirmation } from './post-confirmation';

const event = (
  triggerSource: PostConfirmationTriggerEvent['triggerSource'],
): PostConfirmationTriggerEvent => ({
  version: '1',
  region: 'us-east-2',
  userPoolId: 'us-east-2_pool',
  userName: 'native-sam',
  callerContext: { awsSdkVersion: '1', clientId: 'client' },
  triggerSource,
  request: { userAttributes: { email: 'sam@example.com' } },
  response: {},
});

const fakeCognito = () => {
  const sent: AdminSetUserPasswordCommand[] = [];
  return {
    sent,
    client: {
      send: (command: AdminSetUserPasswordCommand) => {
        sent.push(command);
        return Promise.resolve({});
      },
    },
  };
};

describe('post-confirmation', () => {
  it('replaces any password set at sign-up once the owner confirms with the emailed code', async () => {
    const { client, sent } = fakeCognito();
    const confirmed = event('PostConfirmation_ConfirmSignUp');

    await expect(makePostConfirmation(client)(confirmed)).resolves.toBe(confirmed);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.input).toMatchObject({
      UserPoolId: 'us-east-2_pool',
      Username: 'native-sam',
      Permanent: true,
    });
    expect(String(sent[0]?.input.Password)).toMatch(/^.{40,}$/);
  });

  it('leaves other confirmations alone', async () => {
    const { client, sent } = fakeCognito();
    const forgot = event('PostConfirmation_ConfirmForgotPassword');

    await expect(makePostConfirmation(client)(forgot)).resolves.toBe(forgot);
    expect(sent).toEqual([]);
  });
});
