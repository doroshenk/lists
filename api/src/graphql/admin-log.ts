import { randomUUID } from 'node:crypto';
import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { Db, Row } from './db';

const DAY = 24 * 3_600_000;
const KEEP = 90 * DAY;
const SHOWN = 200;

/** One thing an admin did, and to whom. */
export interface AdminLogEntry {
  at: number;
  action: string;
  /** Whose account it was about, kept even after it is deleted, as the record of what was done. */
  email: string;
}

/**
 * Notes something an admin did, for 90 days. Only the resolver writes the log, and nothing in the
 * API changes or deletes it.
 */
export async function noteAdminAction(
  db: Db,
  action: string,
  email: string,
  now: number,
): Promise<void> {
  await db.client.send(
    new PutCommand({
      TableName: db.tableName,
      // Sorted by time; the random part keeps two in the same moment apart.
      Item: {
        pk: 'ADMINLOG',
        sk: `${String(now).padStart(15, '0')}#${randomUUID()}`,
        action,
        email,
        at: now,
        expiresAt: Math.floor((now + KEEP) / 1000),
      },
      ConditionExpression: 'attribute_not_exists(pk)',
    }),
  );
}

/** The latest entries, newest first. */
export async function adminLog(db: Db, now: number): Promise<AdminLogEntry[]> {
  const entries: AdminLogEntry[] = [];
  let next: Row | undefined;
  do {
    const page = await db.client.send(
      new QueryCommand({
        TableName: db.tableName,
        KeyConditionExpression: 'pk = :log',
        ExpressionAttributeValues: { ':log': 'ADMINLOG' },
        ScanIndexForward: false,
        Limit: SHOWN - entries.length,
        ...(next && { ExclusiveStartKey: next }),
      }),
    );
    for (const row of page.Items ?? [])
      if (Number(row.expiresAt) * 1000 > now)
        entries.push({ at: Number(row.at), action: String(row.action), email: String(row.email) });
    next = page.LastEvaluatedKey;
  } while (next && entries.length < SHOWN);
  return entries;
}
