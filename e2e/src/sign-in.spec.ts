import { CODE, expect, expectAccessible, signInElsewhere, test } from './app';

test.use({ signedIn: false, displayName: null });

test('someone new signs in with a code, gives a name and reaches their lists', async ({ page }, {
  project,
}) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('alex@example.com');
  await page.getByRole('button', { name: 'Email me a code' }).click();

  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('That code is not right');
  await expectAccessible(page);
  await page.getByLabel('Code').fill(CODE);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('Enter a name');
  await expectAccessible(page);
  await page.getByLabel('Display name').fill('Alex');
  await page.getByRole('button', { name: 'Continue' }).click();

  const phone = project.name === 'iphone' ? 'iPhone' : 'Android';
  await expect(page.getByRole('button', { name: phone, pressed: true })).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();
});

test('a sign-in screen left open opens the app once someone has signed in in another tab', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByLabel('Email')).toBeVisible();
  await signInElsewhere(page);

  await page.getByLabel('Email').fill('alex@example.com');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Display name')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
