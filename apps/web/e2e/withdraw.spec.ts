/**
 * Withdrawal: a participant withdraws during a session, and the researcher's export no longer
 * holds their sessions or events; only their participant row remains, marked as withdrawn.
 */
import { expect, test } from '@playwright/test';

import { E2E } from './env';
import { downloadExport, logIn, records, watchConsole } from './helpers';

test('a participant withdraws, and their data leaves the export', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const studentProblems = watchConsole(page);

  await page.goto('/join');
  await page.getByLabel('Study code').fill(E2E.joinCode);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('I have read the text above and agree to take part.').check();
  await page.getByRole('button', { name: 'Join the study' }).click();
  await page.getByLabel('I have saved my code.').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start session 1' }).click();
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  await run.click();
  await expect(page.getByTestId('test-summary')).toBeVisible();
  // The chip reads "You take part as P017" to screen readers.
  const code = /P\d{3}/.exec(await page.locator('.participant-chip').innerText())?.[0] ?? '';
  expect(code).toMatch(/^P\d{3}$/);

  await page.getByRole('button', { name: 'What’s being recorded' }).click();
  await page.getByRole('button', { name: 'Withdraw from the study' }).click();
  await page.getByRole('button', { name: 'Withdraw and delete my data' }).click();
  await expect(page).toHaveURL(/\/withdrawn$/);

  // ----- Researcher -----
  const research = await browser.newPage();
  const researchProblems = watchConsole(research, /401/);
  await logIn(research);
  await research.getByRole('link', { name: E2E.studyTitle }).click();
  const text = await downloadExport(research);

  const participant = records(text('participants.csv')).find((p) => p.code === code);
  expect(participant?.withdrawnAt).not.toBe('');
  const id = participant?.id ?? 'missing';
  expect(records(text('sessions.csv')).filter((s) => s.participantId === id)).toEqual([]);
  expect(records(text('session_summary.csv')).filter((s) => s.participantId === id)).toEqual([]);
  expect(text('events.jsonl')).not.toContain(id);
  expect(text('events_code_run.csv')).not.toContain(id);

  expect([...studentProblems, ...researchProblems]).toEqual([]);
});
