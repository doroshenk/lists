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
      ['/install', 'Add Lists to your Home Screen'],
      ['/admin', 'Admin'],
      ['/admin/people/user-2/photos', 'Photos'],
      ['/no-such-page', 'Page not found'],
    ] as const)
      test(heading, async ({ page }) => {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        if (path === '/') {
          await expect(page.getByText('1 item')).toBeVisible();
          await expect(page.getByRole('link', { name: 'Show me how' })).toBeVisible();
        }
        await expectAccessible(page);
      });

    test('list settings', async ({ page }) => {
      await page.goto('/lists/11111111-1111-4111-8111-111111111111/settings');
      await page.getByRole('button', { name: 'Change icon' }).click();
      await expect(page.getByRole('radio', { name: 'Box' })).toBeVisible();
      await expectAccessible(page);

      await page.getByRole('button', { name: 'Transfer ownership' }).click();
      await expect(page.getByText('Pending invite link')).toBeVisible();
      await expectAccessible(page);

      await page.getByRole('button', { name: 'Delete list' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectAccessible(page);
    });

    test('an invite', async ({ page }) => {
      await page.goto('/i/a-token');
      await expect(page.getByRole('heading', { level: 1, name: 'Costco' })).toBeVisible();
      await expectAccessible(page);
    });

    test('inviting someone', async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { value: undefined });
      });
      await page.goto('/lists/11111111-1111-4111-8111-111111111111/settings');
      await page.getByRole('button', { name: 'Invite someone' }).click();
      await expect(page.getByLabel('Invite link')).toBeVisible();
      await expectAccessible(page);
    });

    test('a list with a theme', async ({ page }) => {
      await page.goto('/lists/11111111-1111-4111-8111-111111111111/settings');
      await page.getByRole('radio', { name: 'Amber' }).check();
      await expectAccessible(page);

      await page.getByRole('link', { name: 'Back to the list' }).click();
      await expect(page.locator('.list-view[data-list-theme="amber"]')).toBeVisible();
      await expectAccessible(page);

      await page.getByRole('link', { name: 'Back to My Lists' }).click();
      await expect(page.locator('[data-list-theme="amber"]')).toBeVisible();
      await expectAccessible(page);
    });

    test('an item', async ({ page }) => {
      await page.goto('/lists/11111111-1111-4111-8111-111111111111/items/item-bananas');
      await page.getByLabel('Name').fill('');
      await page.getByRole('button', { name: 'Done' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await expectAccessible(page);
    });

    test('a list', async ({ page }) => {
      await page.goto('/lists/11111111-1111-4111-8111-111111111111');
      await page.getByRole('button', { name: /^Checked/ }).click();
      await page.getByLabel('Add an item').fill('bananas');
      await expect(page.getByText('Bananas is already on the list')).toBeVisible();
      await expectAccessible(page);

      await page.getByRole('button', { name: 'Clear checked items' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectAccessible(page);
    });
  });
}
