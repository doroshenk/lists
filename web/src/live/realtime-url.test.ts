import { describe, expect, it } from 'vitest';
import { realtime } from './realtime-url';

describe('realtime', () => {
  it('says where to connect, and proves who is asking', () => {
    const { url, authorization } = realtime(
      'https://abc.appsync-api.us-east-2.amazonaws.com/graphql',
      'the-token',
    );
    const { protocol, host, pathname, searchParams } = new URL(url);

    expect(authorization).toEqual({
      host: 'abc.appsync-api.us-east-2.amazonaws.com',
      Authorization: 'the-token',
    });
    expect([protocol, host, pathname]).toEqual([
      'wss:',
      'abc.appsync-realtime-api.us-east-2.amazonaws.com',
      '/graphql',
    ]);
    expect(JSON.parse(atob(searchParams.get('header') ?? ''))).toEqual(authorization);
    expect(atob(searchParams.get('payload') ?? '')).toBe('{}');
  });
});
