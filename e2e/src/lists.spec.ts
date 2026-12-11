import { expect, test } from './app';

test('someone makes a list', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'New list' }).click();
  await page.getByLabel('Name').fill('Costco');
  await page.getByRole('radio', { name: 'Box' }).check();
  await page.getByRole('button', { name: 'Create list' }).click();

  await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();
  const costco = page.getByRole('listitem').filter({ hasText: 'Costco' });
  await expect(costco).toContainText('📦');
  await expect(costco).toContainText('No items');
});
