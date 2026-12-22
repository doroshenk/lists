import { expect, test } from './app';

test('someone makes a list', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'New list' }).click();
  await page.getByLabel('Name').fill('Costco');
  await page.getByRole('radio', { name: 'Box' }).check();
  await page.getByRole('radio', { name: 'Green' }).check();
  await page.getByRole('button', { name: 'Create list' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Costco' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to My Lists' }).click();
  const costco = page.getByRole('listitem').filter({ hasText: 'Costco' });
  await expect(costco).toContainText('📦');
  await expect(costco).toContainText('No items');
  await expect(costco.getByRole('link')).toHaveAttribute('data-list-theme', 'green');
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

test('someone gives a list a theme, which colors it everywhere', async ({ page }) => {
  const teal = 'rgb(15, 107, 100)';
  await page.goto('/lists/11111111-1111-4111-8111-111111111111/settings');
  await expect(page.getByRole('radio', { name: 'No theme' })).toBeChecked();
  await page.getByRole('radio', { name: 'Teal' }).check();
  await page.getByRole('link', { name: 'Back to the list' }).click();

  const title = page.getByRole('heading', { level: 1, name: 'Groceries' });
  await expect(title).toHaveCSS('color', teal);
  await expect(page.getByRole('heading', { name: 'Items' })).toHaveCSS('color', teal);
  await page.getByRole('link', { name: 'Back to My Lists' }).click();
  await expect(page.getByRole('heading', { name: 'Groceries' })).toHaveCSS('color', teal);

  await page.getByRole('link', { name: /Groceries/ }).click();
  await page.getByRole('link', { name: 'List settings' }).click();
  await expect(page.getByRole('radio', { name: 'Teal' })).toBeChecked();
  await page.getByRole('radio', { name: 'No theme' }).check();
  await page.getByRole('link', { name: 'Back to the list' }).click();
  await expect(title).not.toHaveCSS('color', teal);
});
