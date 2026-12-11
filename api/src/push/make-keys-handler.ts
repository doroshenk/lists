import { PutSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { makeKeyMaker } from './make-keys';
import { readSecret } from './read-secret';

const client = new SecretsManagerClient({});
const SecretId = process.env.SECRET_ID ?? '';

export const handler = makeKeyMaker({
  read: () => readSecret(client, SecretId),
  async write(SecretString) {
    await client.send(new PutSecretValueCommand({ SecretId, SecretString }));
  },
});
