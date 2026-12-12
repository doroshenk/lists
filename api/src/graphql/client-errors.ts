import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { conditionFailed, type Db } from './db';
import { UserError } from './errors';
import { reportsKey } from './keys';

/** What the app says about an error it did not expect: web/src/errors/report.ts. */
export interface ErrorReport {
  /** The kind of error, such as TypeError. */
  name: string;
  /** The screen, with ids left out, such as /lists/:id. */
  where: string;
  /** Where in the app's own code, without the address it was served from. */
  stack: string;
}

// The same shapes the app makes, so that nobody can put their own words in the log this way.
const NAME = /^(?:Error|NotAnError|[A-Z][A-Za-z]{0,60}(?:Error|Exception|Problem))$/;
const WHERE = /^(?:\/(?:[a-z-]{1,20}|:id)?){1,20}$/;
const FRAME = /^[\w$.<>]{0,100}@\/[\w./-]{0,200}:\d{1,7}:\d{1,7}$/;
const MAX_WHERE = 200;
const MAX_FRAMES = 10;
const MAX_STACK = 2000;

/** The app sends at most 5 a session; this stops anyone sending more to set the alarm off. */
const REPORTS_PER_HOUR = 5;
const HOUR_SECONDS = 60 * 60;

/**
 * Writes the report to the log, where an alarm counts the CLIENT_ERROR lines. Nothing in it says
 * who sent it, and anything the app would not send is refused. Past a few an hour from one person,
 * it is dropped without a word, as the app has nothing to do about that.
 */
export async function reportError(
  db: Db,
  userId: string,
  report: ErrorReport,
  now = Date.now(),
): Promise<true> {
  const { name, where, stack } = report;
  if (!NAME.test(name) || !isWhere(where) || !isStack(stack)) throw new UserError('REPORT_INVALID');
  if (await counted(db, userId, now))
    console.log(`CLIENT_ERROR ${JSON.stringify({ name, where, stack })}`);
  return true;
}

const isWhere = (where: string): boolean => where.length <= MAX_WHERE && WHERE.test(where);

function isStack(stack: string): boolean {
  if (stack === '') return true;
  const frames = stack.split('\n');
  return (
    stack.length <= MAX_STACK &&
    frames.length <= MAX_FRAMES &&
    frames.every((frame) => FRAME.test(frame))
  );
}

/** Whether this one is within the hour's few. */
async function counted(db: Db, userId: string, now: number): Promise<boolean> {
  const hour = Math.floor(now / 1000 / HOUR_SECONDS);
  try {
    await db.client.send(
      new UpdateCommand({
        TableName: db.tableName,
        Key: reportsKey(userId, hour),
        UpdateExpression: 'ADD #count :one SET expiresAt = :end',
        ConditionExpression: 'attribute_not_exists(#count) OR #count < :max',
        ExpressionAttributeNames: { '#count': 'count' },
        ExpressionAttributeValues: {
          ':one': 1,
          ':max': REPORTS_PER_HOUR,
          // Kept a day after its hour, for the admin panel to add up.
          ':end': (hour + 25) * HOUR_SECONDS,
        },
      }),
    );
    return true;
  } catch (error) {
    if (conditionFailed(error)) return false;
    throw error;
  }
}
