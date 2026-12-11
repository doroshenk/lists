import type { Page } from '@playwright/test';
import { expect, expectAccessible, loseSignal, test } from './app';

/** A picture from the phone's camera or library. */
async function pictureFrom(page: Page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [400, 300];
    const context = canvas.getContext('2d');
    if (context) context.fillStyle = 'green';
    context?.fillRect(0, 0, 400, 300);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });
  return { name: 'bananas.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
}

const thumbnail = (page: Page) => page.getByRole('button', { name: 'View photo of Bananas' });
const openList = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Groceries/ }).click();
  await expect(page.getByText('Synced')).toBeVisible();
};
const addPhoto = async (page: Page, label: string) => {
  await page.getByRole('link', { name: /Bananas/ }).click();
  await page.getByLabel(label).setInputFiles(await pictureFrom(page));
  await expect(thumbnail(page).getByRole('img', { includeHidden: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
};

test('someone adds a photo to an item, looks at it and takes it off', async ({ page }) => {
  await openList(page);
  await addPhoto(page, 'Choose photo');

  // It is uploaded, and comes back from the API.
  const picture = thumbnail(page).locator('img');
  await expect(picture).toHaveAttribute('src', /^https:/);
  await expectAccessible(page);

  await thumbnail(page).click();
  const viewer = page.getByRole('dialog', { name: 'Photo of Bananas' });
  await expect(viewer.getByRole('img')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(viewer).toBeHidden();

  await page.getByRole('link', { name: /Bananas/ }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Synced')).toBeVisible();
  await expect(thumbnail(page)).toBeHidden();
});

test('a photo taken with no signal is uploaded once there is one', async ({ page }) => {
  await openList(page);
  const findSignal = await loseSignal(page);
  await addPhoto(page, 'Take photo');
  await expect(thumbnail(page).locator('img')).toHaveAttribute('src', /^blob:/);
  await expect(page.getByText('Offline · 1 change waiting')).toBeVisible();

  await findSignal();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  await expect(thumbnail(page).locator('img')).toHaveAttribute('src', /^https:/);
});
