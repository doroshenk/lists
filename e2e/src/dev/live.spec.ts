import { expect, test } from '@playwright/test';
import { addItem, shareAList } from './two-people';

test('what one person changes shows on the other phone within 2 seconds', async ({
  page,
  browser,
}, { project }) => {
  test.setTimeout(120_000);
  const { guest, name, listUrl } = await shareAList(page, browser, `${project.name}-live`);
  await page.goto(listUrl);

  // The first change may have to wait for AWS to start things up.
  await addItem(page, 'Bread');
  await expect(guest.getByRole('checkbox', { name: 'Bread' })).toBeVisible({ timeout: 30_000 });
  await addItem(guest, 'Butter');
  await expect(page.getByRole('checkbox', { name: 'Butter' })).toBeVisible({ timeout: 30_000 });

  await addItem(page, 'Milk');
  await expect(guest.getByRole('checkbox', { name: 'Milk' })).toBeVisible({ timeout: 2_000 });
  await guest.getByRole('checkbox', { name: 'Milk' }).click();
  await expect(page.getByRole('button', { name: 'Checked (1)' })).toBeVisible({ timeout: 2_000 });

  // Who is on it shows too: once the owner takes the guest off, the list leaves the guest's My
  // Lists.
  await guest.getByRole('link', { name: 'Back to My Lists' }).click();
  await expect(guest.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  await page.getByRole('link', { name: 'List settings' }).click();
  await page.getByRole('button', { name: /^Remove / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(guest.getByRole('link', { name: new RegExp(name) })).toBeHidden({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Delete list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();
});
