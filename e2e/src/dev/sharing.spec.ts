import { expect, test, type Locator, type Page } from '@playwright/test';
import { ask, openAsTestUser } from './test-user';

/** Waits for something another person did, which shows up the next time the page loads. */
const expectAfterReload = (page: Page, what: Locator) =>
  expect(async () => {
    await page.reload();
    await expect(what).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });

const addItem = async (page: Page, name: string) => {
  await page.getByLabel('Add an item').fill(name);
  await page.getByLabel('Add an item').press('Enter');
};

test('two people share a list, and one who is removed loses it', async ({ page, browser }, {
  project,
}) => {
  test.setTimeout(120_000);
  // Without a share sheet, the app shows the link.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
  });
  const owner = await openAsTestUser(page, `${project.name}-sharer`);
  const guest = await (await browser.newContext()).newPage();
  await openAsTestUser(guest, `${project.name}-guest`);

  // A run that failed leaves its list behind.
  const { lists } = (await ask(owner, '{ lists { id role } }')) as {
    lists: { id: string; role: string }[];
  };
  for (const { id, role } of lists)
    if (role === 'owner') await ask(owner, `mutation { deleteList(listId: "${id}") }`);

  const name = `Sharing ${String(Date.now())}`;
  await page.getByRole('link', { name: 'New list' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const listUrl = page.url();

  await page.getByRole('link', { name: 'List settings' }).click();
  await page.getByRole('button', { name: 'Invite someone' }).click();
  const link = await page.getByLabel('Invite link').inputValue();

  await guest.goto(link);
  await expect(guest.getByText('invited you to')).toBeVisible();
  await expect(guest.getByRole('heading', { level: 1, name })).toBeVisible();
  await guest.getByRole('button', { name: 'Join list' }).click();
  await expect(guest).toHaveURL(listUrl);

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
