import { expect, test } from './app';

test('someone makes a list', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'New list' }).click();
  await page.getByLabel('Name').fill('Costco');
  await page.getByRole('radio', { name: 'Box' }).check();
  await page.getByRole('button', { name: 'Create list' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Costco' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to My Lists' }).click();
  const costco = page.getByRole('listitem').filter({ hasText: 'Costco' });
  await expect(costco).toContainText('📦');
  await expect(costco).toContainText('No items');
});

test('someone changes a list, then deletes it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Groceries/ }).click();
  await page.getByRole('link', { name: 'List settings' }).click();
  await page.getByLabel('List name').fill('Shopping');
  await page.getByLabel('List name').press('Enter');
  await expect(page.getByText('Saved')).toBeVisible();
  await page.getByRole('button', { name: 'Change icon' }).click();
  await page.getByRole('radio', { name: 'Box' }).check();
  await page.getByRole('link', { name: 'Back to the list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shopping' })).toBeVisible();

  await page.getByRole('link', { name: 'List settings' }).click();
  await expect(page.getByRole('button', { name: 'Change icon' })).toHaveText('📦');
  await page.getByRole('button', { name: 'Delete list' }).click();
  await expect(page.getByRole('dialog')).toContainText('for you, Sam Jones, and Mo');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('No lists yet')).toBeVisible();
});
