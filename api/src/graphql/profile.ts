import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { validateDisplayName } from '@lists/shared';
import { getAll, type Db } from './db';
import { UserError } from './errors';
import { profileKey } from './keys';

export interface Me {
  id: string;
  displayName: string | null;
}

export async function getMe(db: Db, userId: string): Promise<Me> {
  const { Item } = await db.client.send(
    new GetCommand({ TableName: db.tableName, Key: profileKey(userId), ConsistentRead: true }),
  );
  const displayName: unknown = Item?.displayName;
  return { id: userId, displayName: typeof displayName === 'string' ? displayName : null };
}

export async function updateDisplayName(db: Db, userId: string, input: string): Promise<Me> {
  const result = validateDisplayName(input);
  if (!result.ok)
    throw new UserError(
      result.error === 'required' ? 'DISPLAY_NAME_REQUIRED' : 'DISPLAY_NAME_TOO_LONG',
    );

  await db.client.send(
    new UpdateCommand({
      TableName: db.tableName,
      Key: profileKey(userId),
      UpdateExpression: 'SET displayName = :name',
      ExpressionAttributeValues: { ':name': result.name },
    }),
  );
  return { id: userId, displayName: result.name };
}

/** Those of these people who have names. */
export async function displayNames(db: Db, userIds: string[]): Promise<Map<string, string>> {
  const rows = await getAll(db, [...new Set(userIds)].map(profileKey));
  const names = new Map<string, string>();
  for (const { pk, displayName } of rows)
    if (typeof displayName === 'string') names.set(String(pk).slice('USER#'.length), displayName);
  return names;
}
