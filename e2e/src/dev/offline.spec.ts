import { expect, test, type Page } from '@playwright/test';
import { addItem, shareAList } from './two-people';

const loseSignal = (page: Page) => page.context().setOffline(true);
const findSignal = async (page: Page) => {
  await page.context().setOffline(false);
  await expect(page.getByText('Synced', { exact: true })).toBeVisible({ timeout: 30_000 });
};
/** Changes something about an item, on its own screen. */
const change = async (page: Page, item: string, field: string, value: string) => {
  await page.getByRole('link', { name: new RegExp(item) }).click();
  await page.getByLabel(field).fill(value);
  await page.getByRole('button', { name: 'Done' }).click();
};

test('two phones that change a list with no signal agree once they have one', async ({
  page,
  browser,
}, { project }) => {
  test.setTimeout(150_000);
  const { guest, listUrl } = await shareAList(page, browser, `${project.name}-offline`);
  await page.goto(listUrl);
  for (const item of ['Milk', 'Eggs', 'Bread']) {
    await addItem(page, item);
    await expect(guest.getByRole('checkbox', { name: item })).toBeVisible({ timeout: 30_000 });
  }

  await loseSignal(page);
  await loseSignal(guest);
  // Different fields of one item: both are kept.
  await change(page, 'Milk', 'Quantity', '2 cartons');
  await change(guest, 'Milk', 'Note', 'oat');
  await guest.getByRole('checkbox', { name: 'Milk' }).click();
  // The same field: the last change wins, though it is the first to arrive.
  await change(page, 'Eggs', 'Quantity', '6');
  await change(guest, 'Eggs', 'Quantity', '12');
  // Deleting beats changing, though the change was made later.
  await page.getByRole('button', { name: 'Delete Bread' }).click();
  await change(guest, 'Bread', 'Note', 'sliced');
  // Both add the same thing: both are kept.
  await addItem(page, 'Jam');
  await addItem(guest, 'Jam');
  await expect(guest.getByText(/Offline · \d changes waiting/)).toBeVisible();

  await findSignal(guest);
  await findSignal(page);
  for (const phone of [page, guest]) {
    await expect(phone.getByRole('checkbox', { name: 'Jam' })).toHaveCount(2, { timeout: 30_000 });
    await expect(phone.getByText(/^12 · Added by/)).toBeVisible({ timeout: 30_000 });
    await expect(phone.getByRole('checkbox', { name: 'Bread' })).toBeHidden({ timeout: 30_000 });
    await phone.getByRole('button', { name: 'Checked (1)' }).click();
    await phone.getByRole('link', { name: /Milk/ }).click();
    await expect(phone.getByLabel('Quantity')).toHaveValue('2 cartons');
    await expect(phone.getByLabel('Note')).toHaveValue('oat');
    await phone.getByRole('button', { name: 'Cancel' }).click();
  }

  // Someone taken off the list while they have no signal loses it, and what they did to it.
  await loseSignal(guest);
  await addItem(guest, 'Cheese');
  await expect(guest.getByText('Added by you · not synced yet')).toBeVisible();
  await page.getByRole('link', { name: 'List settings' }).click();
  await page.getByRole('button', { name: /^Remove / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('button', { name: /^Remove / })).toBeHidden();
  await guest.context().setOffline(false);
  await expect(guest.getByText(/not on this list any more/)).toBeVisible({ timeout: 30_000 });
  await page.goto(listUrl);
  await expect(page.getByRole('checkbox', { name: 'Eggs' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Cheese' })).toBeHidden();

  await page.getByRole('link', { name: 'List settings' }).click();
  await page.getByRole('button', { name: 'Delete list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();
});
