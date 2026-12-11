import { expect, test, type Locator, type Page } from '@playwright/test';
import { addItem, shareAList } from './two-people';

/** Waits for something another person did, which shows up the next time the page loads. */
const expectAfterReload = (page: Page, what: Locator) =>
  expect(async () => {
    await page.reload();
    await expect(what).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });

test('two people share a list, and one who is removed loses it', async ({ page, browser }, {
  project,
}) => {
  test.setTimeout(120_000);
  const { guest, name, listUrl, link } = await shareAList(page, browser, project.name);

  // Both of them change it.
  await addItem(guest, 'Milk');
  await page.goto(listUrl);
  await expectAfterReload(page, page.getByRole('checkbox', { name: 'Milk' }));
  await addItem(page, 'Eggs');
  await page.getByRole('checkbox', { name: 'Milk' }).click();
  await expectAfterReload(guest, guest.getByRole('checkbox', { name: 'Eggs' }));
  await expectAfterReload(guest, guest.getByRole('button', { name: 'Checked (1)' }));

  await page.getByRole('link', { name: 'List settings' }).click();
  await page.getByRole('button', { name: /^Remove / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('button', { name: /^Remove / })).toBeHidden();

  await guest.reload();
  await expect(guest.getByText(/not on this list any more/)).toBeVisible();
  await guest.goto(link);
  await expect(guest.getByText(/This invite no longer works/)).toBeVisible();
  await guest.getByRole('link', { name: 'Go to My Lists' }).click();
  await expect(guest.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  await expect(guest.getByText(name)).toBeHidden();

  await page.getByRole('button', { name: 'Delete list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();
});
