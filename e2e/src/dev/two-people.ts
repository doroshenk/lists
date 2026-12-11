import { expect, type Browser, type Page } from '@playwright/test';
import { ask, openAsTestUser } from './test-user';

export const addItem = async (page: Page, name: string) => {
  await page.getByLabel('Add an item').fill(name);
  await page.getByLabel('Add an item').press('Enter');
};

/**
 * Makes a list as one test user, at the page, and puts another on it with an invite link. Tests
 * that run at the same time need different `who`.
 */
export async function shareAList(page: Page, browser: Browser, who: string) {
  // Without a share sheet, the app shows the link.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
  });
  const owner = await openAsTestUser(page, `${who}-sharer`);
  const guest = await (await browser.newContext()).newPage();
  await openAsTestUser(guest, `${who}-guest`);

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

  return { guest, name, listUrl, link };
}
