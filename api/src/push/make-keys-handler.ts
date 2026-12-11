import {
  GetSecretValueCommand,
  PutSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import { makeKeyMaker } from './make-keys';

const client = new SecretsManagerClient({});
const SecretId = process.env.SECRET_ID ?? '';

export const handler = makeKeyMaker({
  async read() {
    const { SecretString } = await client.send(new GetSecretValueCommand({ SecretId }));
    return SecretString ?? '';
  },
  async write(SecretString) {
    await client.send(new PutSecretValueCommand({ SecretId, SecretString }));
  },
});
