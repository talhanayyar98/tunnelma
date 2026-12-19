/**
 * Accounts (ADR 0020): an admin makes an account and hands over its one-time password; its owner
 * must choose their own before anything else opens; the admin deactivates it, which logs them out.
 */
import { expect, test } from '@playwright/test';

import { logIn, watchConsole } from './helpers';

test('an admin makes an account, its owner chooses a password, and the admin deactivates it', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const adminProblems = watchConsole(page, /401/);
  await logIn(page);
  const email = `new-${String(Date.now())}@example.org`;

  // ----- The admin makes the account -----
  await page.getByRole('link', { name: 'Accounts' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeVisible();
  // The list's selects are labelled "Role of …": the form's fields are looked up within it.
  const form = page.getByRole('region', { name: 'New account' });
  await form.getByLabel('Name').fill('Noora Newcomer');
  await form.getByLabel('Email').fill(email);
  await form.getByLabel('Role').selectOption('viewer');
  await form.getByRole('button', { name: 'Create account' }).click();
  const oneTime = (await page.getByTestId('one-time-password').innerText()).trim();
  expect(oneTime.length).toBeGreaterThanOrEqual(12);
  await page.getByRole('button', { name: 'Done' }).click();
  const row = page.getByRole('row', { name: new RegExp(email) });
  await expect(row).toContainText('Has a one-time password');

  // ----- Its owner logs in and must choose a password first -----
  const context = await browser.newContext();
  const owner = await context.newPage();
  const ownerProblems = watchConsole(owner, /401|403/);
  await owner.goto('/researcher/login');
  await owner.getByLabel('Email').fill(email);
  await owner.getByLabel('Password').fill(oneTime);
  await owner.getByRole('button', { name: 'Log in' }).click();
  await expect(owner).toHaveURL(/\/researcher\/account$/);
  await expect(owner.getByText('Choose your own password first')).toBeVisible();
  // The rest of the dashboard waits.
  await owner.goto('/researcher/tasks');
  await expect(owner).toHaveURL(/\/researcher\/account$/);

  await owner.getByLabel('The password you were given').fill(oneTime);
  await owner.getByLabel('New password', { exact: true }).fill('three unrelated words');
  await owner.getByLabel('New password again').fill('three unrelated words');
  await owner.getByRole('button', { name: 'Change password' }).click();
  await expect(owner).toHaveURL(/\/researcher$/);
  await expect(owner.getByRole('link', { name: 'Accounts' })).toHaveCount(0);

  // ----- The admin deactivates it: the owner is logged out -----
  await page.reload();
  await expect(row).toContainText('Active');
  await row.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(row).toContainText('Deactivated');
  await owner.goto('/researcher/tasks');
  await expect(owner).toHaveURL(/\/researcher\/login/);

  // ----- The activity log has it all -----
  await page.getByRole('link', { name: 'Activity' }).click();
  for (const text of ['Created an account', 'Changed their password', 'Deactivated an account']) {
    await expect(page.getByText(text).first()).toBeVisible();
  }
  expect([...adminProblems, ...ownerProblems]).toEqual([]);
});
