import { afterEach, describe, expect, it, vi } from 'vitest';
import { graphql } from '../api/graphql';
import { amplifyPushApi } from './amplify-push-api';

vi.mock('../api/graphql', () => ({ graphql: vi.fn() }));
afterEach(() => {
  vi.mocked(graphql).mockReset();
});

describe('push notifications at the API', () => {
  it('gets the key they are signed with', async () => {
    vi.mocked(graphql).mockResolvedValue({ pushKey: 'abc' });

    expect(await amplifyPushApi.key()).toBe('abc');
  });

  it('saves where to send them, and forgets it', async () => {
    const address = { endpoint: 'https://a', p256dh: 'b', auth: 'c' };
    await amplifyPushApi.save(address);
    expect(graphql).toHaveBeenLastCalledWith(
      expect.stringContaining('savePushSubscription'),
      address,
    );

    await amplifyPushApi.remove('https://a');
    expect(graphql).toHaveBeenLastCalledWith(expect.stringContaining('removePushSubscription'), {
      endpoint: 'https://a',
    });
  });
});
