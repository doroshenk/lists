// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config';

const config = {
  userPoolId: 'us-east-2_example',
  userPoolClientId: 'client',
  authDomain: 'auth.example.com',
  graphqlUrl: 'https://api.example.com/graphql',
};

const answering = (body: unknown, init?: ResponseInit) =>
  vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), init)));
const offline = () => vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));

beforeEach(() => {
  localStorage.clear();
});

describe('loadConfig', () => {
  it('fetches the settings from the site the app came from', async () => {
    const fetcher = answering(config);

    expect(await loadConfig(fetcher)).toEqual(config);
    expect(fetcher).toHaveBeenCalledWith('/config.json');
  });

  it('uses the saved copy with no signal', async () => {
    await loadConfig(answering(config));

    expect(await loadConfig(offline())).toEqual(config);
  });

  it('saves changed settings for the next time the app is opened', async () => {
    await loadConfig(answering(config));
    const moved = { ...config, userPoolClientId: 'new-client' };
    expect(await loadConfig(answering(moved))).toEqual(config);

    await vi.waitFor(async () => {
      expect(await loadConfig(offline())).toEqual(moved);
    });
  });

  it('fails with no signal on the very first visit', async () => {
    await expect(loadConfig(offline())).rejects.toThrow('Failed to fetch');
  });

  it.each([
    ['a missing file', answering({}, { status: 404 })],
    ['incomplete settings', answering({ userPoolId: 'x' })],
  ])('refuses %s, and does not save it', async (_, fetcher) => {
    await expect(loadConfig(fetcher)).rejects.toThrow('config.json');
    await expect(loadConfig(offline())).rejects.toThrow('Failed to fetch');
  });

  it('gets by with a copy an older version saved, with no signal', async () => {
    const older = {
      userPoolId: config.userPoolId,
      userPoolClientId: config.userPoolClientId,
      authDomain: config.authDomain,
    };
    localStorage.setItem('lists-config', JSON.stringify(older));

    expect(await loadConfig(offline())).toEqual({ ...older, graphqlUrl: '' });
    expect(await loadConfig(answering(config))).toEqual(config);
  });

  it('ignores a damaged saved copy', async () => {
    localStorage.setItem('lists-config', '{oops');

    expect(await loadConfig(answering(config))).toEqual(config);
  });
});
