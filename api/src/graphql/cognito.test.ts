import type { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { describe, expect, it, vi } from 'vitest';
import { makeDeleteUser } from './cognito';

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
