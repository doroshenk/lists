import { describe, expect, it, vi } from 'vitest';
import { makeSignedPost } from './signed-post';

describe('signed post', () => {
  it('signs what it sends as the function', async () => {
    const fetched = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({})));
    const post = makeSignedPost({
      url: 'https://api.example.com/graphql',
      region: 'us-east-2',
      credentials: { accessKeyId: 'AKID', secretAccessKey: 'secret', sessionToken: 'session' },
      fetch: fetched,
    });
    await post('{"query":"q"}');

    const [url, init] = fetched.mock.calls[0] ?? [];
    expect(url).toBe('https://api.example.com/graphql');
    expect(init).toMatchObject({ method: 'POST', body: '{"query":"q"}' });
    expect(init?.headers).toMatchObject({
      'content-type': 'application/json',
      'x-amz-security-token': 'session',
      authorization: expect.stringMatching(
        /^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/us-east-2\/appsync\/aws4_request/,
      ) as unknown,
    });
    expect(JSON.stringify(init?.headers)).not.toContain('secret');
  });
});
