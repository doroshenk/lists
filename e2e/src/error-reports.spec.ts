import { expect, test } from './app';

test('an error nothing caught is reported, without what it was about', async ({
  page,
  backend,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'My Lists' })).toBeVisible();

  await page.evaluate(() => {
    setTimeout(() => {
      throw new TypeError('Milk for Sam');
    });
  });

  await expect.poll(() => backend.errorReports.length).toBe(1);
  const [report] = backend.errorReports.splice(0);
  expect(report).toMatchObject({ name: 'TypeError', where: '/' });
  expect(JSON.stringify(report)).not.toContain('Milk');
});
