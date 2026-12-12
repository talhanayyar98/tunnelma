/**
 * Phase 2 "done when": a researcher writes a task with a hint, builds a study with two conditions,
 * three sessions and a questionnaire, and makes a test code for each condition. Each test
 * participant does all three sessions: in "Hints", three failed runs bring the hint with its
 * "why" line; in "No support", no hint appears. The export links the sessions and shows the
 * triggers of both conditions.
 */
import type { Browser, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { downloadExport, logIn, records, watchConsole } from './helpers';

const HINT = 'Return the number itself.';

test('a study with two conditions runs over three sessions, and the export links them', async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const researchProblems = watchConsole(page, /401/);
  await logIn(page);

  // ----- A task with a hint, in a task set -----
  const stamp = String(Date.now());
  const title = `Hint task ${stamp}`;
  await page.goto('/researcher/tasks/new');
  await page.getByLabel('Title').fill(title);
  // The example a new task starts from has one hint: make it this task's.
  await page.getByLabel('Hint 1 (Markdown)').fill(HINT);
  await page.getByRole('button', { name: 'Test this task' }).click();
  await expect(page.locator('.check-result')).toContainText(
    'Passed. Saving records that this version passed.',
    { timeout: 90_000 },
  );
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page).toHaveURL(/\/researcher\/tasks\/hint-task-\d+$/, { timeout: 30_000 });
  await expect(page.getByText('Revision 1:')).toBeVisible({ timeout: 30_000 });

  const setTitle = `Set ${stamp}`;
  await page.goto('/researcher/task-sets/new');
  await page.getByLabel('Title').fill(setTitle);
  await page.getByRole('button', { name: title }).click();
  await page.getByRole('button', { name: 'Create task set' }).click();
  await expect(page.getByText('Task set created')).toBeVisible();

  // ----- The study: three sessions of the set -----
  await page.goto('/researcher/studies/new');
  await page.getByLabel('Title').fill(`Over time ${stamp}`);
  await page.getByRole('button', { name: 'Create the study' }).click();
  // The study's link names it by its title.
  await expect(page).toHaveURL(new RegExp(`/researcher/studies/over-time-${stamp}$`));
  const studyUrl = page.url();

  await page.getByRole('link', { name: 'Schedule', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Task set' })
    .selectOption({ label: `${setTitle} (1 tasks)` });
  // A new session takes the task set of the one before it.
  await page.getByRole('button', { name: 'Add session' }).click();
  await page.getByRole('button', { name: 'Add session' }).click();
  await expect(page.locator('.schedule-item')).toHaveCount(3);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Schedule saved')).toBeVisible();

  // ----- Conditions: chosen in advance; no waiting before support, so a test is quick -----
  await page.getByRole('link', { name: 'Conditions', exact: true }).click();
  const assignment = page.getByRole('region', { name: 'Assignment' });
  await assignment.getByRole('radio', { name: /Chosen in advance/ }).check();
  await assignment.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Assignment saved')).toBeVisible();

  const none = page.getByRole('region', { name: 'No support' });
  await none.getByLabel('Nothing for the first (s) of a task').fill('0');
  await none.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('No support saved')).toBeVisible();

  await page.getByRole('button', { name: 'Add condition' }).click();
  const hints = page.getByRole('region', { name: 'Condition 2' });
  await hints.getByLabel('Name').fill('Hints');
  await hints.getByLabel('Nothing for the first (s) of a task').fill('0');
  await hints.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Hints saved')).toBeVisible();

  // ----- A questionnaire after each session -----
  await page.getByRole('link', { name: 'Questionnaires', exact: true }).click();
  await page.getByRole('button', { name: /NASA-TLX \(raw\)/ }).click();
  await page.getByRole('button', { name: 'Save questionnaire' }).click();
  await expect(page.getByTestId('questionnaire')).toHaveCount(1);

  // ----- One test code per condition -----
  await page.getByRole('link', { name: 'Participants', exact: true }).click();
  const codes: Record<string, { code: string; personalCode: string }> = {};
  for (const condition of ['No support', 'Hints']) {
    await page.getByLabel('How many').fill('1');
    await page.getByRole('combobox', { name: 'For', exact: true }).selectOption('test');
    await page.getByRole('combobox', { name: 'Condition' }).selectOption({ label: condition });
    await page.getByRole('button', { name: 'Make codes' }).click();
    const row = page.locator('.new-codes tbody tr');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(condition);
    codes[condition] = {
      code: (await row.locator('.code-chip').innerText()).trim(),
      personalCode: (await row.locator('.personal-code').innerText()).trim(),
    };
    await page.getByRole('button', { name: 'Done' }).click();
  }

  // ----- Open the study -----
  await page.goto(studyUrl);
  await page.getByRole('combobox', { name: 'Status' }).selectOption('active');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('button', { name: 'Open and save' }).click();
  await expect(page.getByText('Study saved')).toBeVisible();

  // ----- Each test participant does all three sessions -----
  const studentProblems: string[] = [];
  for (const condition of ['No support', 'Hints']) {
    const personalCode = codes[condition]?.personalCode ?? '';
    studentProblems.push(...(await takePart(browser, personalCode, condition === 'Hints')));
  }

  // ----- The export -----
  await page.goto(studyUrl);
  const text = await downloadExport(page);
  const participants = records(text('participants.csv'));
  const idOf = (condition: string): string =>
    participants.find((p) => p.code === codes[condition]?.code)?.id ?? 'missing';

  const summary = records(text('session_summary.csv'));
  expect(summary).toHaveLength(6);
  for (const condition of ['No support', 'Hints']) {
    const rows = summary.filter((s) => s.participantId === idOf(condition));
    expect(rows.map((s) => [s.session, s.condition, s.endReason, s.tasksSolved])).toEqual([
      ['1', condition, 'finished', '1'],
      ['2', condition, 'finished', '1'],
      ['3', condition, 'finished', '1'],
    ]);
  }
  // The task version was fixed when the study opened: every session got the same one.
  const versions = new Set(records(text('sessions.csv')).map((s) => s.tasks));
  expect(versions.size).toBe(1);

  const outcomes = (condition: string): Set<string> =>
    new Set(
      records(text('events_support_trigger.csv'))
        .filter((e) => e.participantId === idOf(condition))
        .map((e) => e.outcome ?? ''),
    );
  expect(outcomes('No support')).toContain('logged_only');
  expect(outcomes('No support')).not.toContain('delivered');
  expect(outcomes('Hints')).toContain('delivered');
  expect(outcomes('Hints')).not.toContain('logged_only');

  const rated = records(text('events_hint_rated.csv'));
  expect(rated.map((e) => [e.participantId, e.rating])).toEqual(
    Array.from({ length: 3 }, () => [idOf('Hints'), 'helpful']),
  );
  const shown = records(text('events_hint_shown.csv'));
  expect(new Set(shown.map((e) => e.text))).toEqual(new Set([HINT]));
  // Six workload scales after each of the six sessions.
  expect(records(text('questionnaire_answers.csv'))).toHaveLength(36);
  expect(records(text('questionnaire_scores.csv'))).toHaveLength(6);

  expect([...researchProblems, ...studentProblems]).toEqual([]);
});

/** A test participant does the study's three sessions in a browser of their own. */
async function takePart(browser: Browser, personalCode: string, hints: boolean): Promise<string[]> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems = watchConsole(page);
  for (const n of [1, 2, 3]) {
    await page.goto('/join?with=personal');
    await page.getByLabel('Personal code').fill(personalCode);
    await page.getByRole('button', { name: 'Continue' }).click();
    if (n === 1) {
      await page.getByLabel('I have read the text above and agree to take part.').check();
      await page.getByRole('button', { name: 'Join the study' }).click();
    }
    await page.getByRole('button', { name: `Start session ${String(n)}` }).click();
    await session(page, hints);
  }
  await expect(page.getByText('You have done every session of this study.')).toBeVisible();
  await context.close();
  return problems;
}

/** Three failed runs, the check-in and (with hints) the hint; then solve, finish and answer. */
async function session(page: Page, hints: boolean): Promise<void> {
  await expect(page.getByText('Task 1 of 1')).toBeVisible({ timeout: 60_000 });
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  const editor = page.locator('.monaco-editor');
  const output = page.getByTestId('output');
  const summary = page.getByTestId('test-summary');

  await run.click();
  await expect(summary).toHaveText('Tests: 0 of 1 passed');
  for (const line of ['print(1)', 'print(2)']) {
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(`\n${line}`);
    await page.keyboard.press('Control+Enter');
    await expect(output).toContainText(line === 'print(1)' ? '1' : '1\n2');
  }
  const checkin = page.getByTestId('checkin');
  await checkin.getByRole('button', { name: 'Curious' }).click();
  await expect(checkin).toBeHidden();

  const hint = page.getByTestId('hint');
  if (hints) {
    await expect(hint).toContainText('Why am I seeing this? 3 failed runs in 2 min.', {
      timeout: 30_000,
    });
    await expect(hint).toContainText(HINT);
    const helpful = hint.getByRole('button', { name: 'Helpful', exact: true });
    await helpful.click();
    await expect(helpful).toHaveAttribute('aria-pressed', 'true');
  } else {
    // Two polls go by; the trigger is only logged.
    await page.waitForTimeout(12_000);
    await expect(hint).toHaveCount(0);
  }

  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nanswer = lambda: 42');
  await page.keyboard.press('Control+Enter');
  await expect(summary).toHaveText('All 1 tests passed');
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await page.getByRole('button', { name: 'Finish the session' }).click();

  // The workload questionnaire follows a finished session.
  await expect(page.getByRole('heading', { name: 'Workload' })).toBeVisible({ timeout: 30_000 });
  const items = page.locator('fieldset.q-item');
  await expect(items).toHaveCount(6);
  for (let i = 0; i < 6; i += 1) await items.nth(i).locator('.q-point').nth(8).click();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you!' })).toBeVisible({ timeout: 30_000 });
}
