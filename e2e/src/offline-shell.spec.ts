import { expect, test, type Page } from '@playwright/test';

interface Manifest {
  icons: { src: string; sizes: string }[];
}

/** Opens the app once online and waits until its service worker has stored the shell. */
const openOnline = async (page: Page) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
};

const expectLogoDrawn = (page: Page) =>
  expect
    .poll(() =>
      page
        .getByRole('img', { name: 'Lists' })
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);

test.describe('with no signal, after one visit', () => {
  test.beforeEach(async ({ page, context }) => {
    await openOnline(page);
    await context.setOffline(true);
    // Not stored by the service worker, so this shows the network really is off.
    await expect(page.evaluate(() => fetch('/not-stored.txt'))).rejects.toThrow('Failed to fetch');
  });

  test('the app opens', async ({ page }) => {
    await page.reload();

    await expect(page.getByRole('heading', { level: 1, name: 'My Lists' })).toBeVisible();
    await expectLogoDrawn(page);
  });

  test('a link into the app opens', async ({ page }) => {
    await page.goto('/no-such-page');

    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expectLogoDrawn(page);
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
