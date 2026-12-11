import type { Page } from '@playwright/test';
import { expect, loseSignal, test } from './app';

const add = async (page: Page, name: string) => {
  await page.getByLabel('Add an item').fill(name);
  await page.getByLabel('Add an item').press('Enter');
};

test('someone shops with no signal, and it all arrives once there is one', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Groceries/ }).click();
  await expect(page.getByText('Synced')).toBeVisible();
  const findSignal = await loseSignal(page);
  await expect(page.getByText('Offline')).toBeVisible();

  await add(page, 'Olive oil');
  await add(page, 'Eggs');
  await page.getByRole('checkbox', { name: 'Eggs' }).click();
  await page.getByRole('link', { name: /Bananas/ }).click();
  await page.getByLabel('Quantity').fill('6');
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByText('Added by you · not synced yet')).toBeVisible();
  await expect(page.getByText(/^6 · Added by/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Checked (2)' })).toBeVisible();
  await expect(page.getByText('Offline · 4 changes waiting')).toBeVisible();

  // My Lists knows about it too.
  await page.goBack();
  await expect(page.getByText('2 items')).toBeVisible();
  await page.getByRole('link', { name: /Groceries/ }).click();

  await findSignal();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  await expect(page.getByText('not synced yet')).toBeHidden();

  // The API has it all.
  await page.evaluate(() => {
    indexedDB.deleteDatabase('lists-user-1');
  });
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Olive oil' })).toBeVisible();
  await expect(page.getByText(/^6 · Added by/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Checked (2)' })).toBeVisible();
});
