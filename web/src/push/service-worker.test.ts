import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The file the service worker loads (vite.config.ts), as the browser gets it.
const code = readFileSync(new URL('../../public/push.js', import.meta.url), 'utf8');

const HOME = 'https://lists.example.com';
const LIST = `${HOME}/lists/1`;

const showNotification = vi.fn(() => Promise.resolve());
const openWindow = vi.fn(() => Promise.resolve());
const matchAll = vi.fn();
let happens: (name: string, event: object) => Promise<void>;

beforeEach(() => {
  for (const mock of [showNotification, openWindow, matchAll]) mock.mockClear();
  matchAll.mockResolvedValue([]);
  const listeners = new Map<string, (event: object) => void>();
  runInNewContext(code, {
    URL,
    self: {
      location: { origin: HOME },
      registration: { showNotification },
      clients: { matchAll, openWindow },
      addEventListener: (name: string, listener: (event: object) => void) =>
        listeners.set(name, listener),
    },
  });
  happens = async (name, event) => {
    let work: unknown;
    const waitUntil = (promise: unknown) => {
      work = promise;
    };
    listeners.get(name)?.({ waitUntil, ...event });
    await work;
  };
});

describe('a push', () => {
  it('is shown', async () => {
    const push = { title: 'Alex joined Costco', path: '/lists/1', tag: 'joined-1' };
    await happens('push', { data: { json: () => push } });

    expect(showNotification).toHaveBeenCalledExactlyOnceWith('Alex joined Costco', {
      icon: '/icons/icon-192.png',
      tag: 'joined-1',
      renotify: true,
      data: { path: '/lists/1' },
    });
  });

  it.each([
    ['nothing in it', null],
    [
      'something else in it',
      {
        json: () => {
          throw new SyntaxError('not JSON');
        },
      },
    ],
  ])('is shown even with %s, or phones stop allowing them', async (_, data) => {
    await happens('push', { data });

    expect(showNotification).toHaveBeenCalledExactlyOnceWith(
      'Something changed on your lists',
      expect.objectContaining({ data: { path: '/' } }),
    );
  });

  it.each([
    ['no title or path', {}],
    ['an empty title and path', { title: '', path: '' }],
    ['a title and path that are not text', { title: 7, path: ['/lists/1'] }],
  ])('is shown even with %s, and opens the app', async (_, push) => {
    await happens('push', { data: { json: () => push } });

    expect(showNotification).toHaveBeenCalledExactlyOnceWith(
      'Something changed on your lists',
      expect.objectContaining({ data: { path: '/' } }),
    );
  });
});

describe('tapping one', () => {
  const close = vi.fn();
  const tap = (path = '/lists/1') =>
    happens('notificationclick', { notification: { close, data: { path } } });
  const appAt = (url: string) => {
    const app = {
      url,
      focus: vi.fn(() => Promise.resolve(app)),
      navigate: vi.fn(() => Promise.resolve(app)),
    };
    matchAll.mockResolvedValue([app]);
    return app;
  };

  it('opens the list, and puts the notification away', async () => {
    await tap();

    expect(openWindow).toHaveBeenCalledExactlyOnceWith(LIST);
    expect(close).toHaveBeenCalled();
  });

  it('uses the app if it is already open', async () => {
    const app = appAt(`${HOME}/`);
    await tap();

    expect(app.focus).toHaveBeenCalled();
    expect(app.navigate).toHaveBeenCalledExactlyOnceWith(LIST);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('leaves the app as it is if it is already on that list', async () => {
    const app = appAt(LIST);
    await tap();

    expect(app.focus).toHaveBeenCalled();
    expect(app.navigate).not.toHaveBeenCalled();
  });

  it('opens the app anew if the open one cannot be moved', async () => {
    appAt(`${HOME}/`).navigate.mockRejectedValue(new TypeError('not controlled'));
    await tap();

    expect(openWindow).toHaveBeenCalledExactlyOnceWith(LIST);
  });

  it('never leaves the app', async () => {
    await tap('//example.org/lists/1');

    expect(openWindow).toHaveBeenCalledExactlyOnceWith(`${HOME}/`);
  });
});
