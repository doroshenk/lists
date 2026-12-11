import { CODE, expect, test } from './app';

test('someone shares an invite', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      value: ({ url }: ShareData) => {
        document.title = `Shared ${String(url)}`;
        return Promise.resolve();
      },
    });
  });
  await page.goto('/lists/11111111-1111-4111-8111-111111111111/settings');
  await page.getByRole('button', { name: 'Invite someone' }).click();

  await expect(page.getByText('Invite shared.')).toBeVisible();
  await expect(page).toHaveTitle('Shared http://localhost:4317/i/a-token');
});

test('someone joins a list', async ({ page }) => {
  await page.goto('/i/a-token');
  await expect(page.getByText('Sam Jones invited you to')).toBeVisible();
  await page.getByRole('button', { name: 'Join list' }).click();

  await expect(page).toHaveURL('/lists/22222222-2222-4222-8222-222222222222');
  await expect(page.getByRole('heading', { level: 1, name: 'Costco' })).toBeVisible();
});

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('someone signs in, lands back on the invite and declines it', async ({ page }) => {
    await page.goto('/i/a-token');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.getByLabel('Code').fill(CODE);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Costco' })).toBeVisible();
    await page.getByRole('button', { name: 'Decline' }).click();
    await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();
  });
});
