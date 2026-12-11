import { createECDH } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeKeyMaker } from './make-keys';

let saved: string;
const secret = {
  read: vi.fn(() => Promise.resolve(saved)),
  write: vi.fn((value: string) => {
    saved = value;
    return Promise.resolve();
  }),
};
const makeKeys = makeKeyMaker(secret);
const keys = () => JSON.parse(saved) as { publicKey: string; privateKey: string };

beforeEach(() => {
  vi.clearAllMocks();
  // What Secrets Manager puts there at first.
  saved = 'a random password';
});

describe('the keys push notifications are signed with', () => {
  it('are made the first time, and the private one is told to nobody', async () => {
    const answer = await makeKeys({ RequestType: 'Create' });

    expect(answer.Data).toEqual({ publicKey: keys().publicKey });
    expect(JSON.stringify(answer)).not.toContain(keys().privateKey);
    expect(Buffer.from(keys().publicKey, 'base64url')).toHaveLength(65);
  });

  it('belong together', async () => {
    await makeKeys({ RequestType: 'Create' });

    const curve = createECDH('prime256v1');
    curve.setPrivateKey(Buffer.from(keys().privateKey, 'base64url'));
    expect(curve.getPublicKey('base64url')).toBe(keys().publicKey);
  });

  it.each(['Create', 'Update'])(
    'are never changed, or phones would stop listening (%s)',
    async (RequestType) => {
      await makeKeys({ RequestType: 'Create' });
      const { publicKey } = keys();

      expect((await makeKeys({ RequestType })).Data).toEqual({ publicKey });
      expect(secret.write).toHaveBeenCalledTimes(1);
    },
  );

  it('are left alone when the stack is deleted', async () => {
    await makeKeys({ RequestType: 'Delete' });

    expect(secret.read).not.toHaveBeenCalled();
    expect(secret.write).not.toHaveBeenCalled();
  });

  it('keep the same name, so that CloudFormation does not replace them', async () => {
    const first = await makeKeys({ RequestType: 'Create' });
    const second = await makeKeys({ RequestType: 'Update' });

    expect(second.PhysicalResourceId).toBe(first.PhysicalResourceId);
  });
});
