import { expect, test } from './app';

test('someone shops from a list', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Groceries/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Bananas' })).toBeVisible();

  await page.getByLabel('Add an item').fill('Eggs');
  await page.getByLabel('Add an item').press('Enter');
  await page.getByRole('button', { name: 'Star Eggs' }).click();
  await expect(page.getByRole('region', { name: 'Starred' })).toContainText('Eggs');

  await page.getByRole('checkbox', { name: 'Eggs' }).click();
  await page.getByRole('button', { name: 'Checked (2)' }).click();
  await page.getByRole('checkbox', { name: 'Eggs' }).click();
  await expect(page.getByRole('region', { name: 'Starred' })).toContainText('Eggs');

  await page.getByRole('button', { name: 'Clear checked items' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Milk')).toBeHidden();

  // All of it was saved.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Starred' })).toContainText('Eggs');
  await expect(page.getByRole('button', { name: /^Checked/ })).toBeHidden();
});

test('an item is deleted by swiping it left', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Groceries/ }).click();
  const bananas = page.getByRole('listitem').filter({ hasText: 'Bananas' });
  const button = page.getByRole('button', { name: 'Delete Bananas' });
  await expect(bananas).toBeVisible();
  await expect(button).not.toBeInViewport();

  await bananas.evaluate((row) => {
    row.scrollBy({ left: 100 });
  });
  await expect(button).toBeInViewport();
  await button.click();
  await expect(bananas).toBeHidden();
});

test('someone changes an item', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Groceries/ }).click();
  await page.getByRole('link', { name: /Bananas/ }).click();
  await page.getByLabel('Quantity').fill('6');
  await page.getByLabel('Note').fill('not too ripe');
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByText(/^6 · not too ripe · Added by/)).toBeVisible();

  // The phone's back button goes to My Lists, not back to the item.
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'My Lists' })).toBeVisible();
});
