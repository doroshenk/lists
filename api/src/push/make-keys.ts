import { createECDH } from 'node:crypto';

interface Secret {
  read: () => Promise<string>;
  write: (value: string) => Promise<void>;
}

export interface Keys {
  publicKey: string;
  privateKey: string;
}

/** What CloudFormation is told. */
interface Answer {
  PhysicalResourceId: string;
  Data?: { publicKey: string };
}

/**
 * Makes the pair of keys push notifications are signed with (VAPID), the first time the stack is
 * deployed. CloudFormation calls it on every deploy that changes it, and is told the public key.
 * The keys must never change: phones listen only to the ones they were given.
 */
export const makeKeyMaker =
  ({ read, write }: Secret) =>
  async ({ RequestType }: { RequestType: string }): Promise<Answer> => {
    const answer = { PhysicalResourceId: 'push-keys' };
    if (RequestType === 'Delete') return answer;

    const before = keysIn(await read());
    const keys = before ?? newKeys();
    if (!before) await write(JSON.stringify(keys));
    return { ...answer, Data: { publicKey: keys.publicKey } };
  };

function newKeys(): Keys {
  const curve = createECDH('prime256v1');
  const publicKey = curve.generateKeys('base64url');
  // A private key that begins with zeros comes out short.
  const privateKey = curve.getPrivateKey('hex').padStart(64, '0');
  return { publicKey, privateKey: Buffer.from(privateKey, 'hex').toString('base64url') };
}

export function keysIn(text: string): Keys | undefined {
  try {
    const { publicKey, privateKey } = JSON.parse(text) as Partial<Keys>;
    return publicKey && privateKey ? { publicKey, privateKey } : undefined;
  } catch {
    return undefined;
  }
}
