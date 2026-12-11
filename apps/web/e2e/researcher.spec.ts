import { expect, test } from '@playwright/test';

import { E2E } from './env';

test('the header shows who is logged in, and logging out asks first', async ({ page }) => {
  await page.goto('/researcher/login');
  await page.getByLabel('Email').fill(E2E.email);
  await page.getByLabel('Password').fill(E2E.password);
  await page.getByRole('button', { name: 'Log in' }).click();

  // The account menu names the researcher (the seed's admin is called Admin) and their email.
  const account = page.getByRole('button', { name: /Admin/ });
  await account.click();
  await expect(page.getByText(E2E.email)).toBeVisible();

  // Cancelling keeps the researcher logged in.
  await page.getByRole('button', { name: 'Log out' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Log out of Tunnelma?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/researcher$/);

  await account.click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await dialog.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Researcher login' })).toBeVisible();

  // The login is gone on the server too.
  await page.goto('/researcher');
  await expect(page).toHaveURL(/\/researcher\/login/);
});
