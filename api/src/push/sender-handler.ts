import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { SQSEvent } from 'aws-lambda';
import { keysIn, type Keys } from './make-keys';
import { readSecret } from './read-secret';
import { makeSender } from './sender';
import { makePostPush } from './web-push';

const secrets = new SecretsManagerClient({});

let keys: Keys | undefined;
/** The keys never change, so they are read once. */
async function readKeys(): Promise<Keys> {
  keys ??= keysIn(await readSecret(secrets, process.env.SECRET_ID ?? ''));
  if (!keys) throw new Error('The keys for push notifications have not been made');
  return keys;
}

const send = makeSender(
  {
    tableName: process.env.TABLE_NAME ?? '',
    client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
  },
  makePostPush(readKeys),
  readKeys,
);

export const handler = async ({ Records }: SQSEvent): Promise<void> => {
  for (const { body } of Records) await send(body);
};
