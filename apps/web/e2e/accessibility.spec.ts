/**
 * Accessibility (Phase 5, step 6): axe checks the WCAG 2.1 A and AA rules on every page a
 * participant goes through, from the landing page to the thank-you page, with the task view's
 * check-in, hint and dialogs open, and on the researcher's main pages. Serious and critical
 * findings fail.
 */
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { expectAccessible } from './axe';
import { hintStudy, logIn, typeAtEnd } from './helpers';

test('every page a participant sees passes the accessibility checks', async ({ page, request }) => {
  test.setTimeout(240_000);
  const study = await hintStudy(request, 'Accessible');

  await page.goto('/');
  await expectAccessible(page, 'the landing page');
  await page.goto('/join');
  await expectAccessible(page, 'the join page');
  await page.getByLabel('Study code').fill(study.joinCode);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: study.title })).toBeVisible();
  await expectAccessible(page, 'the consent page');
  await page.getByLabel('I have read the text above and agree to take part.').check();
  await page.getByRole('button', { name: 'Join the study' }).click();
  await expect(page.getByTestId('personal-code')).toBeVisible();
  await expectAccessible(page, 'the personal code');
  await page.getByLabel('I have saved my code.').check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('button', { name: 'Start the session' })).toBeVisible();
  await expectAccessible(page, 'the sessions page');
  await page.getByRole('button', { name: 'Start the session' }).click();
  await expect(page.getByRole('heading', { name: 'How you feel' })).toBeVisible();
  await expectAccessible(page, 'a questionnaire');
  await page.getByRole('radio', { name: '3' }).check();
  await page.getByRole('button', { name: 'Send' }).click();

  const run = page.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  await expectAccessible(page, 'the task view');
  await page.getByRole('button', { name: 'What’s being recorded' }).click();
  await expectAccessible(page, 'what’s being recorded');
  await page.keyboard.press('Escape');

  // Three failed runs bring a check-in and a hint.
  await run.click();
  await expect(page.getByTestId('test-summary')).toHaveText('Tests: 0 of 3 passed');
  await expectAccessible(page, 'the test results');
  for (const line of ['print(1)', 'print(2)']) {
    await typeAtEnd(page, `\n${line}`);
    await page.keyboard.press('Control+Enter');
    await expect(page.getByTestId('output')).toContainText(line === 'print(1)' ? '1' : '1\n2');
  }
  await expect(page.getByTestId('checkin')).toBeVisible();
  await expect(page.getByTestId('hint')).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page, 'a check-in and a hint');
  await page.getByTestId('checkin').getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expectAccessible(page, 'the finish dialog');
  await page.getByRole('button', { name: 'Finish the session' }).click();
  await expect(page.getByTestId('participant-code')).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page, 'the thank-you page');
});

test('the researcher’s main pages pass the accessibility checks', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/researcher/login');
  await expectAccessible(page, 'the login page');
  await logIn(page);
  await expectAccessible(page, 'the studies list');

  const pages: [string, string][] = [
    ['/researcher/studies/new', 'the new-study page'],
    ['/researcher/tasks', 'the task list'],
    ['/researcher/tasks/py-variables', 'the task editor'],
    ['/researcher/task-sets', 'the task sets'],
    ['/researcher/task-sets/new', 'the new task set'],
    ['/researcher/account', 'the account page'],
    ['/researcher/accounts', 'the accounts page'],
    ['/researcher/activity', 'the activity log'],
  ];
  const demo = '/researcher/studies/demo-introductory-python';
  for (const tab of ['', '/conditions', '/schedule', '/questionnaires', '/participants']) {
    pages.push([`${demo}${tab}`, `the demo study${tab || ' setup'}`]);
  }
  for (const tab of ['/sessions', '/groups', '/quality', '/activity']) {
    pages.push([`${demo}${tab}`, `the demo study${tab}`]);
  }
  pages.push(['/researcher/studies/demo-pair-programming/groups', 'the pairs demo’s groups']);
  for (const [url, name] of pages) {
    await page.goto(url);
    await settled(page);
    await expectAccessible(page, name);
  }

  // A session's timeline and a group's swimlanes.
  await page.goto(`${demo}/sessions`);
  await page
    .getByRole('link', { name: /^P\d{3}$/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: /^P\d{3}, session \d$/ })).toBeVisible();
  await expectAccessible(page, 'a session timeline');
  await page.goto('/researcher/studies/demo-pair-programming/groups');
  await page
    .getByRole('link', { name: /^G\d{3}$/ })
    .first()
    .click();
  await settled(page);
  await expectAccessible(page, 'a group timeline');
});

/** Waits for the page's data: no spinner left. */
async function settled(page: Page): Promise<void> {
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('.spinner, [aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
}
