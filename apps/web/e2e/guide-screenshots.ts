import path from 'node:path';

import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

/**
 * The researcher guide's screenshots, from the seeded demo: see playwright.guide.config.ts. Every
 * image has the config's viewport, 1280 by 800.
 */
const IMAGES = path.resolve(import.meta.dirname, '../../../docs/guide/images');
const email = process.env.GUIDE_EMAIL ?? 'admin@example.org';
const password = process.env.GUIDE_PASSWORD ?? '';

async function shot(page: Page, name: string): Promise<void> {
  // Let fonts and the last requests settle, so the image does not catch a spinner.
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(IMAGES, `${name}.png`), animations: 'disabled' });
}

test('the researcher guide screenshots', async ({ browser, page }) => {
  test.skip(password === '', 'Set GUIDE_PASSWORD to the demo admin account’s password.');
  test.setTimeout(180_000);

  // A student at work first, so the Data quality tab has a session running.
  const student = await (await browser.newContext()).newPage();
  await student.goto('/join');
  await student.getByLabel('Study code').fill('TRYME2');
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.getByLabel('I have read the text above and agree to take part.').check();
  await student.getByRole('button', { name: 'Join the study' }).click();
  await student.getByLabel('I have saved my code.').check();
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.getByRole('button', { name: 'Start session 1' }).click();
  await expect(student.getByText('Task 1 of 3')).toBeVisible({ timeout: 60_000 });
  const run = student.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 60_000 });
  await run.click();
  await expect(student.getByTestId('test-summary')).toBeVisible({ timeout: 30_000 });
  await shot(student, 'student-task');

  await page.goto('/researcher/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/researcher$/);
  await shot(page, 'studies');

  await page.getByRole('link', { name: 'Demo: introductory Python' }).click();
  await expect(page.getByRole('heading', { name: 'Joining' })).toBeVisible();
  await shot(page, 'study-setup');

  await page.getByRole('link', { name: 'Data quality', exact: true }).click();
  const active = page.getByRole('region', { name: 'Active now' });
  await expect(active.getByRole('link', { name: /^P\d{3}, session 1$/ }).first()).toBeVisible();
  const quality = page.getByRole('region', { name: 'Data quality' });
  await expect(quality.getByRole('table')).toBeVisible();
  await shot(page, 'data-quality');

  await page.goto('/researcher');
  await page.getByRole('link', { name: 'Demo: pair programming' }).click();
  await page.getByRole('link', { name: 'Conditions', exact: true }).click();
  // The first group condition's collaboration settings.
  const together = page.getByText('Working together', { exact: true }).first();
  await expect(together).toBeVisible();
  await together.evaluate((title) => {
    title.scrollIntoView({ block: 'start' });
    // Below the sticky header.
    window.scrollBy(0, -96);
  });
  await shot(page, 'conditions');

  await page.goto('/researcher/accounts');
  await expect(page.getByRole('heading', { name: 'Accounts', level: 1 })).toBeVisible();
  await shot(page, 'accounts');
});
