import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { can, type Action, type Role } from '@lists/shared';
import type { Db, Row } from './db';
import { UserError } from './errors';
import { memberKey } from './keys';

/** The ids the app makes for lists and items. */
export const isUuid = (id: string): boolean =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

export const roleIn = (memberRow: Row | undefined): Role | null =>
  memberRow?.role === 'owner' || memberRow?.role === 'member' ? memberRow.role : null;

/** Lets someone carry on only if their place on the list allows all of these actions. */
export async function allow(
  db: Db,
  userId: string,
  listId: string,
  ...actions: Action[]
): Promise<void> {
  if (!isUuid(listId)) throw new UserError('LIST_NOT_FOUND');
  const { Item } = await db.client.send(
    new GetCommand({
      TableName: db.tableName,
      Key: memberKey(listId, userId),
      ConsistentRead: true,
    }),
  );
  const role = roleIn(Item);
  // Someone who is not on a list is not told whether it exists.
  if (!role) throw new UserError('LIST_NOT_FOUND');
  if (!actions.every((action) => can(role, action))) throw new UserError('NOT_ALLOWED');
}
