/**
 * Phase 1 "done when": a student joins, solves a task and answers a check-in; a researcher sees
 * the session on the timeline and downloads an export whose CSV columns match the data dictionary.
 */
import { expect, test } from '@playwright/test';

import { E2E } from './env';
import { downloadExport, records, watchConsole } from './helpers';

test('a student solves a task, and a researcher sees the session and exports it', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const studentProblems = watchConsole(page);

  // ----- Student -----
  await page.goto('/join');
  await page.getByLabel('Study code').fill(E2E.joinCode.toLowerCase());
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: E2E.studyTitle })).toBeVisible();
  await page.getByLabel('I have read the text above and agree to take part.').check();
  await page.getByRole('button', { name: 'Join the study' }).click();

  // The personal code is shown once, to come back with; then the progress page.
  await expect(page.getByTestId('personal-code')).toHaveText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await page.getByLabel('I have saved my code.').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  // The participant's pages are named after the study.
  await expect(page).toHaveURL(/\/study\/demo-introductory-python$/);
  await page.getByRole('button', { name: 'Start session 1' }).click();
  await expect(page.getByText('Task 1 of 3')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({
    timeout: 90_000,
  });

  // Three failed runs within 2 minutes bring a check-in (the demo study's setting). Shortcuts use
  // Control: the Desktop Chrome profile reports Windows, so the editor expects Ctrl, not Cmd.
  const editor = page.locator('.monaco-editor');
  const output = page.getByTestId('output');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByTestId('test-summary')).toHaveText('Tests: 0 of 3 passed');
  for (const line of ['print(1)', 'print(2)']) {
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(`\n${line}`);
    await page.keyboard.press('Control+Enter');
    await expect(output).toContainText(line === 'print(1)' ? '1' : '1\n2');
  }
  const card = page.getByTestId('checkin');
  await expect(card).toContainText('Why now: 3 failed runs in 2 min.');
  await card.getByRole('button', { name: 'Curious' }).click();
  await card.getByLabel('Unpleasant … pleasant').fill('7');
  await card.getByRole('button', { name: 'Send' }).click();
  await expect(card).toBeHidden();

  // Now solve it.
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nminutes_per_day = hours_per_day * minutes_per_hour');
  await page.keyboard.type('\nprint(minutes_per_day)');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByTestId('test-summary')).toHaveText('All 3 tests passed');
  await expect(output).toContainText('1440');

  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await page.getByRole('button', { name: 'Finish the session' }).click();
  const code = (await page.getByTestId('participant-code').innerText({ timeout: 30_000 })).trim();
  expect(code).toMatch(/^P\d{3}$/);

  // ----- Researcher -----
  const research = await browser.newPage();
  // Before logging in, the page asks who is logged in and gets 401.
  const researchProblems = watchConsole(research, /401/);
  await research.goto('/researcher');
  await research.getByLabel('Email').fill(E2E.email);
  await research.getByLabel('Password').fill(E2E.password);
  await research.getByRole('button', { name: 'Log in' }).click();
  await research.getByRole('link', { name: E2E.studyTitle }).click();
  await research
    .getByRole('link', { name: /sessions/i })
    .first()
    .click();
  await research.getByRole('link', { name: code, exact: true }).click();

  // The session's link names the study and the participant's session.
  await expect(research).toHaveURL(
    new RegExp(`/researcher/studies/demo-introductory-python/sessions/${code}-1$`),
  );
  await expect(research.getByRole('heading', { name: `${code}, session 1` })).toBeVisible();
  await expect(research.getByText(/1 task solved · 1 check-in answered/)).toBeVisible();
  const lane = (id: string) => research.locator(`.lane[data-lane="${id}"]`);
  await expect(lane('tasks')).toContainText('py-variables');
  await expect(lane('runs').locator('.marker')).toHaveCount(4);
  await expect(lane('runs').locator('.marker[data-kind="passed"]')).toHaveCount(1);
  // One marker when the card appeared, one for the answer.
  await expect(lane('checkins').locator('.marker[data-kind="shown"]')).toHaveCount(1);
  await expect(lane('checkins').locator('.marker[data-kind="answered"]')).toHaveCount(1);
  await expect(
    research.getByRole('cell', { name: /^answered: curious after \d+ ms$/ }),
  ).toBeVisible();
  await expect(research.getByRole('cell', { name: '3 of 3 tests passed' })).toBeVisible();
  expect(Number(await lane('edits').locator('span').first().innerText())).toBeGreaterThan(0);

  // ----- Export -----
  // Every page of the study has the export button.
  await research.getByRole('link', { name: 'Sessions' }).click();
  const text = await downloadExport(research);

  // The check-in answer is in the export, under the participant's pseudonymous id.
  const participant = records(text('participants.csv')).find((p) => p.code === code);
  const answers = records(text('events_checkin_response.csv')).filter(
    (e) => e.participantId === participant?.id,
  );
  expect(answers).toEqual([
    expect.objectContaining({ outcome: 'answered', itemId: 'curious', valence: '7' }),
  ]);
  expect([...studentProblems, ...researchProblems]).toEqual([]);
});
