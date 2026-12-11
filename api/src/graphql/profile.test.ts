import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it, vi } from 'vitest';
import { UserError } from './errors';
import { getMe, updateDisplayName } from './profile';

const dbAnswering = (answer: object) => ({
  tableName: 'table',
  client: { send: vi.fn(() => Promise.resolve(answer)) },
});
const sent = (db: ReturnType<typeof dbAnswering>) =>
  (db.client.send.mock.calls as unknown as [GetCommand | UpdateCommand][]).map(([c]) => c);

describe('getMe', () => {
  it("reads the caller's own profile", async () => {
    const db = dbAnswering({ Item: { pk: 'USER#u1', sk: 'PROFILE', displayName: 'Alex' } });

    expect(await getMe(db, 'u1')).toEqual({ id: 'u1', displayName: 'Alex' });
    const [command] = sent(db);
    expect(command).toBeInstanceOf(GetCommand);
    expect(command?.input).toEqual({
      TableName: 'table',
      Key: { pk: 'USER#u1', sk: 'PROFILE' },
      ConsistentRead: true,
    });
  });

  it('has no display name until first-run setup saves one', async () => {
    expect(await getMe(dbAnswering({}), 'u1')).toEqual({ id: 'u1', displayName: null });
  });
});

describe('updateDisplayName', () => {
  it("saves the name, tidied, on the caller's own profile", async () => {
    const db = dbAnswering({});

    expect(await updateDisplayName(db, 'u1', '  Alex ')).toEqual({ id: 'u1', displayName: 'Alex' });
    const [command] = sent(db);
    expect(command).toBeInstanceOf(UpdateCommand);
    expect(command?.input).toEqual({
      TableName: 'table',
      Key: { pk: 'USER#u1', sk: 'PROFILE' },
      UpdateExpression: 'SET displayName = :name',
      ExpressionAttributeValues: { ':name': 'Alex' },
    });
  });

  it.each([
    ['  ', 'DISPLAY_NAME_REQUIRED'],
    ['a'.repeat(31), 'DISPLAY_NAME_TOO_LONG'],
  ])('refuses %j', async (name, message) => {
    const db = dbAnswering({});

    await expect(updateDisplayName(db, 'u1', name)).rejects.toThrow(new UserError(message));
    expect(db.client.send).not.toHaveBeenCalled();
  });
});
