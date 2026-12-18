/**
 * Phase 4, generated hints (plan §7, test 1), with the fake model: a researcher sets the model,
 * tries a hint and opens a course study. Failed runs bring a generated hint marked "Written by
 * AI", which the student rates. A reply that gives the solution twice falls back to the task's
 * scripted hint, and so does a model that is too slow. In the export, hints.csv has every hint
 * with its request, reply, model and prompt version, and no request names the participant or
 * holds the reference solution.
 */
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { generatedHintsDisclosure } from '@tunnelma/shared';

import { downloadExport, logIn, records, typeAtEnd, watchConsole } from './helpers';

const TASK = 'Minutes in a day';
const SCRIPTED = [
  'You can multiply two variables with',
  'Check that the new variable is called exactly',
];
const SOLUTION_LINE = 'minutes_per_day = hours_per_day * minutes_per_hour';

test('generated hints come from the model, fall back to scripted ones, and are all exported', async ({
  page,
  browser,
}) => {
  test.setTimeout(420_000);
  const researchProblems = watchConsole(page, /401/);
  await logIn(page);
  const stamp = String(Date.now());

  // ----- A task set with a bundled task, and a study of one session -----
  const setTitle = `Generated set ${stamp}`;
  await page.goto('/researcher/task-sets/new');
  await page.getByLabel('Title').fill(setTitle);
  await page.getByRole('button', { name: TASK }).click();
  await page.getByRole('button', { name: 'Create task set' }).click();
  await expect(page.getByText('Task set created')).toBeVisible();

  await page.goto('/researcher/studies/new');
  await page.getByLabel('Title').fill(`Generated ${stamp}`);
  await page.getByRole('button', { name: 'Create the study' }).click();
  await expect(page).toHaveURL(new RegExp(`/researcher/studies/generated-${stamp}$`));
  const studyUrl = page.url();

  await page.getByRole('link', { name: 'Schedule', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Task set' })
    .selectOption({ label: `${setTitle} (1 tasks)` });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Schedule saved')).toBeVisible();

  // ----- The condition gives generated hints, at once and without a pause between them -----
  await page.getByRole('link', { name: 'Conditions', exact: true }).click();
  const condition = page.getByRole('region', { name: 'No support' });
  await condition.getByLabel('Name').fill('Generated');
  await condition.getByRole('combobox', { name: 'Support' }).selectOption('llm');
  await condition.getByLabel('Nothing for the first (s) of a task').fill('0');
  await condition.getByLabel('At least (s) between hints').fill('0');
  await condition.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Generated saved')).toBeVisible();

  // ----- The model: the fake one, with a short time limit -----
  await page.goto(studyUrl);
  const model = page.getByRole('region', { name: 'Generated hints' });
  await model.getByRole('button', { name: 'Choose a model' }).click();
  await model.getByRole('combobox', { name: 'Provider' }).selectOption('fake');
  await expect(model.getByRole('textbox', { name: 'Model' })).toHaveValue('fake-hints-1');
  await model.getByLabel('Time limit (s)').fill('3');
  await model.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Generated-hint settings saved')).toBeVisible();
  await expect(model.getByText('The fake model gives fixed replies.')).toBeVisible();

  // Try a hint before participants get one.
  const trial = page.getByRole('region', { name: 'Try a hint' });
  await trial.getByRole('combobox', { name: 'Task' }).selectOption({ label: TASK });
  await expect(trial.getByLabel('The student’s code')).toHaveValue(/hours_per_day = 24/);
  await trial.getByRole('button', { name: 'Try a hint' }).click();
  const result = page.getByTestId('try-result');
  await expect(result).toContainText('The hint a participant would see');
  await expect(result).toContainText('Request 1: check passed');

  // ----- Open the study, without check-ins so only hints appear -----
  await page.getByLabel('Ask participants how they feel during the tasks').uncheck();
  await page.getByRole('combobox', { name: 'Status' }).selectOption('active');
  await page
    .locator('form')
    .filter({ has: page.getByLabel('Consent text (Markdown)') })
    .getByRole('button', { name: 'Save changes' })
    .click();
  await page.getByRole('button', { name: 'Open and save' }).click();
  await expect(page.getByText('Study saved')).toBeVisible();
  const joinCode = (await page.locator('.join-code').innerText()).trim();

  // ----- A student -----
  const context = await browser.newContext();
  const student = await context.newPage();
  const studentProblems = watchConsole(student);
  await student.goto('/join');
  await student.getByLabel('Study code').fill(joinCode);
  await student.getByRole('button', { name: 'Continue' }).click();
  const disclosure = generatedHintsDisclosure('fake');
  await expect(student.getByRole('region', { name: 'In short' })).toContainText(disclosure);
  await student.getByLabel('I have read the text above and agree to take part.').check();
  await student.getByRole('button', { name: 'Join the study' }).click();
  await student.getByLabel('I have saved my code.').check();
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.getByRole('button', { name: 'Start the session' }).click();
  const chip = await student.locator('.participant-chip').innerText();
  const participantCode = /[PT]\d+/.exec(chip)?.[0] ?? 'no code';

  await student.getByRole('button', { name: 'What’s being recorded' }).click();
  await expect(student.getByRole('dialog')).toContainText(disclosure);
  await student.getByRole('button', { name: 'Got it' }).click();

  const run = student.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  const hint = student.getByTestId('hint');

  // 1. Three failed runs: a generated hint, marked as written by AI.
  await failedRuns(student, [1001, 1002, 1003]);
  await expect(hint).toContainText('Why am I seeing this? 3 failed runs in 2 min.', {
    timeout: 30_000,
  });
  await expect(hint.getByTestId('hint-source')).toHaveText('Written by AI');
  const helpful = hint.getByRole('button', { name: 'Helpful', exact: true });
  await helpful.click();
  await expect(helpful).toHaveAttribute('aria-pressed', 'true');
  await hint.getByRole('button', { name: 'Close the hint' }).click();
  await expect(hint).toHaveCount(0);

  // 2. The model gives the solution, twice: the task's first scripted hint instead.
  await typeAtEnd(student, '\n# fake:solution');
  await failedRuns(student, [1004, 1005, 1006]);
  await expect(hint).toContainText(SCRIPTED[0] ?? '', { timeout: 30_000 });
  await expect(hint.getByTestId('hint-source')).toHaveCount(0);
  await hint.getByRole('button', { name: 'Close the hint' }).click();

  // 3. The model is too slow: after the 3-s limit, the second scripted hint.
  await typeAtEnd(student, '\n# fake:slow');
  await failedRuns(student, [1007, 1008, 1009]);
  await expect(hint).toContainText(SCRIPTED[1] ?? '', { timeout: 30_000 });
  await hint.getByRole('button', { name: 'Close the hint' }).click();

  // Solve and finish, so every event is sent.
  await typeAtEnd(student, `\n${SOLUTION_LINE}`);
  await student.keyboard.press('Control+Enter');
  await expect(student.getByTestId('test-summary')).toHaveText(/^All \d+ tests passed$/);
  await student.getByRole('button', { name: 'Finish', exact: true }).click();
  await student.getByRole('button', { name: 'Finish the session' }).click();
  await expect(student.getByRole('heading', { name: 'Thank you!' })).toBeVisible({
    timeout: 30_000,
  });
  await context.close();

  // ----- The researcher's view: usage, and each request in the session's events -----
  await page.goto(studyUrl);
  await expect(page.getByTestId('llm-budget')).toContainText('tokens used');
  await page.getByRole('link', { name: 'Sessions', exact: true }).click();
  await page.getByRole('link', { name: participantCode, exact: true }).click();
  await page.getByRole('combobox', { name: 'Show' }).selectOption('llm.call');
  const firstCall = page.locator('.event-list details').first();
  await firstCall.locator('summary').click();
  await expect(firstCall).toContainText('Request as sent');
  await expect(firstCall).toContainText('hint-v1');

  // ----- The export -----
  await page.goto(studyUrl);
  const text = await downloadExport(page);
  expect(text('prompts/hint-v1.md')).toContain('# Hint prompt hint-v1');
  const participant = records(text('participants.csv')).find((p) => p.code === participantCode);
  const hints = records(text('hints.csv'));
  expect(
    hints.map((h) => [h.kind, h.fallback, h.provider, h.model, h.promptVersion, h.attempts]),
  ).toEqual([
    ['llm', '', 'fake', 'fake-hints-1', 'hint-v1', '1'],
    ['task', 'rejected', 'fake', 'fake-hints-1', 'hint-v1', '2'],
    ['task', 'timeout', 'fake', 'fake-hints-1', 'hint-v1', '1'],
  ]);
  expect(hints.map((h) => h.rating)).toEqual(['helpful', '', '']);
  expect(hints[0]?.reply).toBe(hints[0]?.text);
  expect(hints[1]?.check).toBe('code_block');
  expect(records(text('events_llm_call.csv'))).toHaveLength(4);
  for (const h of hints) {
    expect(h.prompt).toContain('hours_per_day = 24');
    for (const secret of [
      participantCode,
      participant?.id ?? 'no id',
      h.sessionId ?? 'no session',
      SOLUTION_LINE,
    ]) {
      expect(h.prompt).not.toContain(secret);
    }
  }

  expect([...researchProblems, ...studentProblems]).toEqual([]);
});

/** Failing runs, each printing its number so the test can wait for it. */
async function failedRuns(page: Page, numbers: number[]): Promise<void> {
  const output = page.getByTestId('output');
  for (const n of numbers) {
    await typeAtEnd(page, `\nprint(${String(n)})`);
    await page.keyboard.press('Control+Enter');
    await expect(output).toContainText(String(n));
    await expect(page.getByTestId('test-summary')).toHaveText(/^Tests: 0 of \d+ passed$/);
  }
}
