import { expect, expectAccessible, test } from './app';

// Push notifications come from Google and Apple, so the browser's side of them is pretended too.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let subscription: object | null = null;
    const pushManager = {
      getSubscription: () => Promise.resolve(subscription),
      subscribe: () => {
        subscription = {
          endpoint: 'https://web.push.apple.com/1',
          toJSON: () => ({ keys: { p256dh: 'a', auth: 'b' } }),
          unsubscribe: () => {
            subscription = null;
            return Promise.resolve(true);
          },
        };
        return Promise.resolve(subscription);
      },
    };
    const registration = { pushManager };
    const define = (on: object, name: string, value: unknown) =>
      Object.defineProperty(on, name, { value, configurable: true });
    define(navigator, 'standalone', true);
    define(navigator, 'serviceWorker', {
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
      register: () => Promise.resolve(registration),
      addEventListener: () => undefined,
    });
    define(window, 'PushManager', Object);
    const notification = {
      permission: 'default',
      requestPermission: () => {
        notification.permission = 'granted';
        return Promise.resolve('granted');
      },
    };
    define(window, 'Notification', notification);
  });
});

for (const colorScheme of ['light', 'dark'] as const)
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test('someone turns notifications on, and off again in Settings', async ({ page }) => {
      await page.goto('/');
      const banner = page.getByRole('complementary', { name: 'Notifications' });
      await expect(banner).toBeVisible();
      await expectAccessible(page);
      await banner.getByRole('button', { name: 'Turn on' }).click();
      await expect(banner).toBeHidden();

      await page.getByRole('link', { name: 'Settings' }).click();
      await expect(page.getByRole('button', { name: 'Turn off' })).toBeVisible();
      await expectAccessible(page);
      await page.getByRole('button', { name: 'Turn off' }).click();
      await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();
    });
  });
