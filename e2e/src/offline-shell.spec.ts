import type { Page } from '@playwright/test';
import { expect, test } from './app';

test.use({ signedIn: false, serviceWorkers: 'allow' });

interface Manifest {
  icons: { src: string; sizes: string }[];
}

const signIn = (page: Page) => page.getByRole('heading', { level: 1, name: 'Lists' });

/** Opens the app once online and waits until its service worker has stored the shell. */
const openOnline = async (page: Page) => {
  await page.goto('/');
  await expect(signIn(page)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
};

const expectLogoDrawn = (page: Page) =>
  expect
    .poll(() =>
      page.locator('img[src="/logo.svg"]').evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);

test.describe('with no signal, after one visit', () => {
  test.beforeEach(async ({ page, context }) => {
    await openOnline(page);
    await page.unrouteAll();
    await context.setOffline(true);
    // Not stored by the service worker, so this shows the network really is off.
    await expect(page.evaluate(() => fetch('/not-stored.txt'))).rejects.toThrow('Failed to fetch');
  });

  test('the app opens', async ({ page }) => {
    await page.reload();

    await expect(signIn(page)).toBeVisible();
    await expectLogoDrawn(page);
  });

  test('a link into the app opens', async ({ page }) => {
    await page.goto('/lists/abc-123');

    await expect(signIn(page)).toBeVisible();
    await expectLogoDrawn(page);
  });
});

test.describe('signed in, with no signal', () => {
  test.use({ signedIn: true });

  test('the app opens with the lists and items it had', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.getByText('Synced')).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.unrouteAll();
    await context.setOffline(true);
    await page.reload();

    await expect(page.getByText('Offline')).toBeVisible();
    await page.getByRole('link', { name: /Groceries/ }).click();
    await expect(page.getByText('Bananas')).toBeVisible();
  });
});

test('the manifest icons exist at the sizes it gives', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = (await (await page.request.get(href ?? '')).json()) as Manifest;

  const icons = [...manifest.icons, { src: '/icons/apple-touch-icon.png', sizes: '180x180' }];
  expect(icons).toHaveLength(4);
  for (const { src, sizes } of icons) {
    const actual = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return `${String(image.naturalWidth)}x${String(image.naturalHeight)}`;
    }, src);
    expect(actual, src).toBe(sizes);
  }
});

test('a new version waits until the app is closed, so an open page keeps its files', async ({
  page,
}) => {
  await openOnline(page);

  // The same worker at another address counts as a new version.
  const state = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.register('/sw.js?new-version');
    const worker = registration.installing ?? registration.waiting;
    if (!worker) return 'no new version found';
    return new Promise<string>((resolve) => {
      const settled = () => {
        if (worker.state !== 'installing') resolve(worker.state);
      };
      worker.addEventListener('statechange', settled);
      settled();
    });
  });
  expect(state).toBe('installed');

  await page.waitForTimeout(500);
  expect(
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return [registration.waiting?.scriptURL, registration.active?.scriptURL];
    }),
  ).toEqual([expect.stringMatching(/\?new-version$/), expect.stringMatching(/\/sw\.js$/)]);
});
