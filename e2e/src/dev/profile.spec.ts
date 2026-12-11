import { expect, test } from '@playwright/test';
import { signInTestUser } from './test-user';

test('a name changed on dev is still there later, and signing out works', async ({ page }, {
  project,
}) => {
  await signInTestUser(page, project.name);

  // A brand new test user has first-run setup to get through.
  const settings = page.getByRole('link', { name: 'Settings' });
  const newcomer = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(settings.or(newcomer)).toBeVisible({ timeout: 15_000 });
  if (await newcomer.isVisible()) {
    await page.getByLabel('Display name').fill('Nightly');
    await newcomer.click();
    await page.getByRole('button', { name: 'Skip for now' }).click();
  }

  const name = `Nightly ${String(Date.now())}`;
  await settings.click();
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
