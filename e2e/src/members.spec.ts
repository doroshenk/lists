import { expect, test } from './app';

test('someone looks after who is on a list, then gives it away and leaves', async ({ page }) => {
  await page.goto('/lists/11111111-1111-4111-8111-111111111111/settings');
  const members = page.getByRole('list', { name: 'Members' }).getByRole('listitem');
  await expect(members).toHaveCount(4);

  await page.getByRole('button', { name: 'Revoke' }).click();
  await expect(members).toHaveCount(3);

  await page.getByRole('button', { name: 'Remove Mo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(members).toHaveCount(2);

  await page.getByRole('button', { name: 'Transfer ownership' }).click();
  await page.getByRole('button', { name: 'Make Sam Jones the owner' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Transfer' }).click();

  await page.getByRole('button', { name: 'Leave list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave' }).click();
  await expect(page.getByText('No lists yet')).toBeVisible();
});
