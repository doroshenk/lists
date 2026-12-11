import { expect, expectAccessible, test } from './app';

// Add every new screen here.
for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test.describe('signed out', () => {
      test.use({ signedIn: false });

      test('sign-in and the code', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByLabel('Email')).toBeVisible();
        await expectAccessible(page);

        await page.getByLabel('Email').fill('alex@example.com');
        await page.getByRole('button', { name: 'Email me a code' }).click();
        await expect(page.getByLabel('Code')).toBeVisible();
        await expectAccessible(page);
      });
    });

    test.describe('someone new', () => {
      test.use({ displayName: null });

      test('first-run setup', async ({ page }) => {
        await page.goto('/');
        await page.getByLabel('Display name').fill('Alex');
        await expectAccessible(page);

        await page.getByRole('button', { name: 'Continue' }).click();
        await expect(page.getByText('Step 2 of 2')).toBeVisible();
        await expectAccessible(page);
      });
    });

    for (const [path, heading] of [
      ['/', 'My Lists'],
      ['/new', 'New list'],
      ['/settings', 'Settings'],
      ['/no-such-page', 'Page not found'],
    ] as const)
      test(heading, async ({ page }) => {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        if (path === '/') await expect(page.getByText('6 items · 2 starred')).toBeVisible();
        await expectAccessible(page);
      });
  });
}
