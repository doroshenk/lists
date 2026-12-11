import { expect, test } from '@playwright/test';
import { openAsTestUser } from './test-user';

test('a name changed on dev is still there later, and signing out works', async ({ page }, {
  project,
}) => {
  await openAsTestUser(page, project.name);

  const name = `Nightly ${String(Date.now())}`;
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Display name').fill(name);
  await page.getByLabel('Display name').press('Enter');
  await expect(page.getByText('Saved')).toBeVisible();

  // Without the copy on this phone, the name can only come from the API.
  await page.evaluate(() => {
    localStorage.removeItem('lists-profile');
  });
  await page.reload();
  await expect(page.getByLabel('Display name')).toHaveValue(name);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Email')).toBeVisible();
});
