import type { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { describe, expect, it, vi } from 'vitest';
import { makeDeleteUser, makeDirectory } from './cognito';

const send = vi.fn();
const deleteUser = makeDeleteUser({ send } as unknown as CognitoIdentityProviderClient, 'pool');

describe('deleting someone from Cognito', () => {
  it('means they can no longer sign in', async () => {
    send.mockResolvedValueOnce({});
    await deleteUser('ann');

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ input: { UserPoolId: 'pool', Username: 'ann' } }),
    );
  });

  it('is fine if they have been already', async () => {
    send.mockRejectedValueOnce(
      Object.assign(new Error('no such user'), { name: 'UserNotFoundException' }),
    );

    await expect(deleteUser('ann')).resolves.toBeUndefined();
  });

  it('fails if Cognito does', async () => {
    send.mockRejectedValueOnce(new Error('Cognito is down'));

    await expect(deleteUser('ann')).rejects.toThrow('Cognito is down');
  });
});

describe('the directory of accounts', () => {
  const attrs = (pairs: Record<string, string>) =>
    Object.entries(pairs).map(([Name, Value]) => ({ Name, Value }));

  it('lists every email account, page by page, and leaves out Google stand-ins', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({
        Users: [
          {
            Username: 'name-sam',
            UserCreateDate: new Date(Date.UTC(2030, 0, 1)),
            Enabled: true,
            UserStatus: 'CONFIRMED',
            Attributes: attrs({ sub: 'sam', email: 'sam@example.com' }),
          },
        ],
        PaginationToken: 'more',
      })
      .mockResolvedValueOnce({
        Users: [
          {
            Username: 'name-alex',
            UserCreateDate: new Date(Date.UTC(2030, 0, 2)),
            Enabled: false,
            UserStatus: 'CONFIRMED',
            Attributes: attrs({
              sub: 'alex',
              email: 'alex@example.com',
              identities: '[{"providerName":"Google","userId":"1"}]',
            }),
          },
          { Username: 'google_1', UserStatus: 'EXTERNAL_PROVIDER', Attributes: [] },
          { Username: 'odd' },
        ],
      });
    const directory = makeDirectory(
      { send: list } as unknown as CognitoIdentityProviderClient,
      'pool',
      { send: vi.fn() },
      'sign-ins',
    );

    expect(await directory.accounts()).toEqual([
      {
        username: 'name-sam',
        id: 'sam',
        email: 'sam@example.com',
        createdAt: Date.UTC(2030, 0, 1),
        google: false,
        enabled: true,
      },
      {
        username: 'name-alex',
        id: 'alex',
        email: 'alex@example.com',
        createdAt: Date.UTC(2030, 0, 2),
        google: true,
        enabled: false,
      },
    ]);
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ input: { UserPoolId: 'pool', PaginationToken: 'more' } }),
    );
  });

  it('reads the sign-ins table, page by page', async () => {
    const scan = vi
      .fn()
      .mockResolvedValueOnce({ Items: [{ pk: 'a' }], LastEvaluatedKey: { pk: 'a' } })
      .mockResolvedValueOnce({});
    const directory = makeDirectory(
      { send: vi.fn() } as unknown as CognitoIdentityProviderClient,
      'pool',
      { send: scan },
      'sign-ins',
    );

    expect(await directory.signIns()).toEqual([{ pk: 'a' }]);
    expect(scan).toHaveBeenLastCalledWith(
      expect.objectContaining({ input: { TableName: 'sign-ins', ExclusiveStartKey: { pk: 'a' } } }),
    );
  });

  it("forgets a person's sign-ins, page by page", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({
        Items: [{ pk: 'USER#ann', sk: 'CODE' }],
        LastEvaluatedKey: { pk: 'USER#ann', sk: 'CODE' },
      })
      .mockResolvedValueOnce({ Items: [{ pk: 'USER#ann', sk: 'HOUR#1' }] })
      .mockResolvedValue({});
    const directory = makeDirectory(
      { send: vi.fn() } as unknown as CognitoIdentityProviderClient,
      'pool',
      { send },
      'sign-ins',
    );

    await directory.forgetSignIns('ann');

    const inputs = send.mock.calls.map(([command]) => (command as { input: object }).input);
    expect(inputs).toEqual([
      {
        TableName: 'sign-ins',
        KeyConditionExpression: 'pk = :pk',
        ExpressionAttributeValues: { ':pk': 'USER#ann' },
      },
      {
        TableName: 'sign-ins',
        KeyConditionExpression: 'pk = :pk',
        ExpressionAttributeValues: { ':pk': 'USER#ann' },
        ExclusiveStartKey: { pk: 'USER#ann', sk: 'CODE' },
      },
      { TableName: 'sign-ins', Key: { pk: 'USER#ann', sk: 'CODE' } },
      { TableName: 'sign-ins', Key: { pk: 'USER#ann', sk: 'HOUR#1' } },
    ]);
  });

  it('blocks someone: turns their account off, then signs them out everywhere', async () => {
    const send = vi.fn().mockResolvedValue({});
    const directory = makeDirectory(
      { send } as unknown as CognitoIdentityProviderClient,
      'pool',
      { send: vi.fn() },
      'sign-ins',
    );

    await directory.block('ann');
    await directory.unblock('ann');

    expect(send.mock.calls.map(([command]) => (command as object).constructor.name)).toEqual([
      'AdminDisableUserCommand',
      'AdminUserGlobalSignOutCommand',
      'AdminEnableUserCommand',
    ]);
    for (const [command] of send.mock.calls)
      expect((command as { input: object }).input).toEqual({ UserPoolId: 'pool', Username: 'ann' });
  });
});
