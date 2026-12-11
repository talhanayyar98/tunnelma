import { expect, test } from '@playwright/test';

test('the home page loads and reaches the API and database', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Tunnelma' })).toBeVisible();
  await expect(page.getByTestId('connection-status')).toHaveText(
    'Connected: the API and the database are running.',
  );
  expect(errors).toEqual([]);
});
