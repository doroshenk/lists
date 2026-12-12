import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { isInstalled, isIphone } from '../first-run/phone';
import type { PushApi } from './amplify-push-api';
import { browserPush } from './browser-push';

vi.mock('../first-run/phone', () => ({ isInstalled: vi.fn(), isIphone: vi.fn() }));

const ENDPOINT = 'https://web.push.apple.com/1';
const address = { endpoint: ENDPOINT, keys: { p256dh: 'a-key', auth: 'a-secret' } };
const saved = { endpoint: ENDPOINT, p256dh: 'a-key', auth: 'a-secret' };

const api = {
  key: vi.fn<PushApi['key']>(),
  save: vi.fn<PushApi['save']>(),
  remove: vi.fn<PushApi['remove']>(),
};
const push = browserPush(api);

/** What the browser has been asked to do. */
let subscribed: boolean;
const unsubscribe = vi.fn(() => {
  subscribed = false;
  return Promise.resolve(true);
});
const subscription = { endpoint: ENDPOINT, unsubscribe, toJSON: () => address };
const subscribe = vi.fn<(options: unknown) => Promise<typeof subscription>>(() => {
  subscribed = true;
  return Promise.resolve(subscription);
});
const pushManager = {
  subscribe,
  getSubscription: () => Promise.resolve(subscribed ? subscription : null),
};
const requestPermission = vi.fn<() => Promise<NotificationPermission>>();
const allow = (permission: NotificationPermission, answer = permission) => {
  vi.stubGlobal('Notification', { permission, requestPermission });
  requestPermission.mockResolvedValue(answer);
};

beforeEach(() => {
  vi.clearAllMocks();
  subscribed = false;
  api.key.mockResolvedValue('AQID');
  api.save.mockResolvedValue();
  api.remove.mockResolvedValue();
  vi.mocked(isInstalled).mockReturnValue(false);
  vi.mocked(isIphone).mockReturnValue(false);
  vi.stubGlobal('PushManager', vi.fn());
  vi.stubGlobal('navigator', {
    serviceWorker: {
      ready: Promise.resolve({ pushManager }),
      getRegistration: () => Promise.resolve({ pushManager }),
    },
  });
  allow('default');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('whether this phone gets push notifications', () => {
  it('is off until they are asked for', async () => {
    expect(await push.status()).toBe('off');
  });

  it('is on once they are, and tells the API who has the phone now', async () => {
    subscribed = true;
    allow('granted');

    expect(await push.status()).toBe('on');
    expect(api.save).toHaveBeenCalledExactlyOnceWith(saved);
  });

  it('is on even if the API cannot be told', async () => {
    subscribed = true;
    allow('granted');
    api.save.mockRejectedValue(new ApiProblem('OFFLINE'));

    expect(await push.status()).toBe('on');
  });

  it('is blocked if the phone says no', async () => {
    allow('denied');

    expect(await push.status()).toBe('blocked');
  });

  it('is unavailable where there is no such thing', async () => {
    vi.stubGlobal('PushManager', undefined);

    expect(await push.status()).toBe('unavailable');
  });

  it('is off if the service worker is not there yet', async () => {
    vi.stubGlobal('navigator', {
      serviceWorker: { getRegistration: () => Promise.resolve(undefined) },
    });

    expect(await push.status()).toBe('off');
  });

  it('needs the Home Screen app on an iPhone', async () => {
    vi.mocked(isIphone).mockReturnValue(true);
    vi.stubGlobal('PushManager', undefined);
    expect(await push.status()).toBe('not-installed');

    vi.stubGlobal('PushManager', vi.fn());
    expect(await push.status()).toBe('not-installed');

    vi.mocked(isInstalled).mockReturnValue(true);
    expect(await push.status()).toBe('off');
  });
});

describe('turning them on', () => {
  it('asks for permission, then subscribes', async () => {
    allow('default', 'granted');

    expect(await push.turnOn()).toBe('on');
    expect(subscribe).toHaveBeenCalledExactlyOnceWith({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array([1, 2, 3]),
    });
    expect(api.save).toHaveBeenCalledExactlyOnceWith(saved);
  });

  it('asks at once, as an iPhone lets it only when tapped', () => {
    void push.turnOn();

    expect(requestPermission).toHaveBeenCalledOnce();
  });

  it.each([
    ['denied', 'blocked'],
    ['default', 'off'],
  ] as const)('does not if they answer %s', async (answer, status) => {
    allow('default', answer);

    expect(await push.turnOn()).toBe(status);
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('never asks on an iPhone before the app is installed', async () => {
    vi.mocked(isIphone).mockReturnValue(true);

    expect(await push.turnOn()).toBe('not-installed');
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('leaves them off if the API cannot be told', async () => {
    allow('default', 'granted');
    api.save.mockRejectedValue(new ApiProblem('OFFLINE'));

    await expect(push.turnOn()).rejects.toThrow('OFFLINE');
    expect(subscribed).toBe(false);
  });

  it('gives up if there is never a service worker', async () => {
    vi.useFakeTimers();
    allow('default', 'granted');
    vi.stubGlobal('navigator', { serviceWorker: { ready: new Promise(() => undefined) } });
    const result = expect(push.turnOn()).rejects.toThrow('No service worker');
    await vi.advanceTimersByTimeAsync(10_000);

    await result;
  });
});

describe('forgetting this phone at the API', () => {
  it('tells the API, but leaves them on here', async () => {
    subscribed = true;
    await push.forget();

    expect(api.remove).toHaveBeenCalledExactlyOnceWith(ENDPOINT);
    expect(subscribed).toBe(true);
  });

  it('does nothing if they are off, or there is no such thing', async () => {
    await push.forget();
    vi.stubGlobal('navigator', {});
    await push.forget();

    expect(api.remove).not.toHaveBeenCalled();
  });

  it('gives up after a few seconds, so a weak signal cannot hold up signing out', async () => {
    vi.useFakeTimers();
    subscribed = true;
    api.remove.mockReturnValue(new Promise(() => undefined));
    const result = expect(push.forget()).rejects.toThrow('No answer');
    await vi.advanceTimersByTimeAsync(5_000);

    await result;
  });
});

describe('turning them off', () => {
  it('stops them, here and at the API', async () => {
    subscribed = true;
    await push.turnOff();

    expect(subscribed).toBe(false);
    expect(api.remove).toHaveBeenCalledExactlyOnceWith(ENDPOINT);
  });

  it('works with no signal', async () => {
    subscribed = true;
    api.remove.mockRejectedValue(new ApiProblem('OFFLINE'));
    await push.turnOff();

    expect(subscribed).toBe(false);
  });

  it('does nothing if they are off, or there is no such thing', async () => {
    await push.turnOff();
    vi.stubGlobal('navigator', {});
    await push.turnOff();

    expect(unsubscribe).not.toHaveBeenCalled();
  });
});
