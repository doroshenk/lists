import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { PreAuthenticationTriggerEvent } from 'aws-lambda';

/** docs/plan.md, "Per-user limits": 5 email codes per hour per address. */
export const MAX_SIGN_INS_AN_HOUR = 5;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const YEAR = 366 * DAY;

interface Counts {
  tableName: string;
  client: { send(command: UpdateCommand): Promise<unknown> };
}

const isConditionFailure = (error: unknown): boolean =>
  error instanceof Error && error.name === 'ConditionalCheckFailedException';

/**
 * Pre-authentication trigger. Each sign-in with an emailed code starts here, before the code is
 * sent, so counting sign-ins counts codes. A person (and so an address) gets 5 an hour; after
 * that the sign-in is refused with TOO_MANY_CODES and no email goes out. Only Cognito's user name
 * is kept, never the address: the count for a day, and that they use codes for a year.
 *
 * If the count cannot be kept, people are let in: the limit is there to spare inboxes, and
 * locking everyone out while DynamoDB is down would be worse.
 */
export const makePreAuthentication =
  (counts: Counts, now: () => number = Date.now) =>
  async (event: PreAuthenticationTriggerEvent): Promise<PreAuthenticationTriggerEvent> => {
    const at = now();
    const hour = Math.floor(at / HOUR);
    try {
      await counts.client.send(
        new UpdateCommand({
          TableName: counts.tableName,
          Key: { pk: `USER#${event.userName}`, sk: `HOUR#${String(hour)}` },
          UpdateExpression: 'ADD #count :one SET expiresAt = :expiresAt',
          ConditionExpression: 'attribute_not_exists(#count) OR #count < :max',
          ExpressionAttributeNames: { '#count': 'count' },
          ExpressionAttributeValues: {
            ':one': 1,
            ':max': MAX_SIGN_INS_AN_HOUR,
            ':expiresAt': Math.floor((at + DAY) / 1000),
          },
        }),
      );
      // So the admin panel can tell someone who also signs in with Google uses codes too.
      await counts.client.send(
        new UpdateCommand({
          TableName: counts.tableName,
          Key: { pk: `USER#${event.userName}`, sk: 'CODE' },
          UpdateExpression: 'SET lastAt = :at, expiresAt = :expiresAt',
          ExpressionAttributeValues: { ':at': at, ':expiresAt': Math.floor((at + YEAR) / 1000) },
        }),
      );
    } catch (error) {
      if (isConditionFailure(error)) {
        // For the alarm when anyone reaches a limit.
        console.log(
          `LIMIT_REACHED ${JSON.stringify({ limit: 'TOO_MANY_CODES', user: event.userName })}`,
        );
        throw new Error('TOO_MANY_CODES', { cause: error });
      }
      console.error('Could not count a sign-in', error);
    }
    return event;
  };

export const handler = makePreAuthentication({
  tableName: process.env.TABLE_NAME ?? '',
  client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
});
