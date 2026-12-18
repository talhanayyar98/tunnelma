/**
 * Phase 4, state estimates (plan §7, test 2), with the shipped course-v1 and the ML service the
 * test run starts: a researcher chooses the model, sees that it learned from synthetic data and
 * reads its card, and adds the estimate rule to a solo condition. While a student works, the
 * support poll makes an estimate a minute; they appear in the session's Estimates lane and in the
 * export, never on the student's page. The student's browser never asks for face or mouse code.
 */
import { expect, test } from '@playwright/test';

import { downloadExport, logIn, records, typeAtEnd, watchConsole } from './helpers';

const TASK = 'Minutes in a day';
/**
 * What a course study's browser must never load: the lab's face and mouse signal code, and
 * MediaPipe's model and wasm (served under /face/). Pyodide's own wasm runs the student's code.
 */
const LAB_CODE = /mediapipe|face[-_]?landmarker|vision_wasm|\/face\/|signals?[-_/](face|mouse)/i;

test('a course study estimates states once a minute with course-v1', async ({ page, browser }) => {
  test.setTimeout(420_000);
  const researchProblems = watchConsole(page, /401/);
  await logIn(page);
  const stamp = String(Date.now());

  // ----- A task set with one task, and a course study of one session -----
  const setTitle = `Estimates set ${stamp}`;
  await page.goto('/researcher/task-sets/new');
  await page.getByLabel('Title').fill(setTitle);
  await page.getByRole('button', { name: TASK }).click();
  await page.getByRole('button', { name: 'Create task set' }).click();
  await expect(page.getByText('Task set created')).toBeVisible();

  await page.goto('/researcher/studies/new');
  await page.getByLabel('Title').fill(`Estimates ${stamp}`);
  await page.getByRole('button', { name: 'Create the study' }).click();
  await expect(page).toHaveURL(new RegExp(`/researcher/studies/estimates-${stamp}$`));
  const studyUrl = page.url();

  await page.getByRole('link', { name: 'Schedule', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Task set' })
    .selectOption({ label: `${setTitle} (1 tasks)` });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Schedule saved')).toBeVisible();

  // ----- The model: course-v1, which learned from synthetic data -----
  await page.goto(studyUrl);
  const estimation = page.getByRole('region', { name: 'State estimation' });
  const model = estimation.getByRole('combobox', { name: 'Model' });
  await expect(model.getByRole('option', { name: 'course-v1 (synthetic data)' })).toBeAttached();
  await model.selectOption('course-v1');
  await expect(estimation.getByText('course-v1 was trained on synthetic data.')).toBeVisible();
  const card = estimation.getByTestId('model-card');
  await card.locator('summary').click();
  await expect(card).toContainText('## Limitations');
  await estimation.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('State estimation saved')).toBeVisible();

  // ----- The condition: no support, so the estimate rule's triggers are only logged -----
  await page.getByRole('link', { name: 'Conditions', exact: true }).click();
  const condition = page.getByRole('region', { name: 'No support' });
  await condition.getByLabel('After the state estimate says struggling').check();
  await expect(condition.getByLabel('Probability at least')).toHaveValue('0.7');
  await expect(condition.getByText('This study uses course-v1.')).toBeVisible();
  await condition.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('No support saved')).toBeVisible();

  // ----- Open the study, without check-ins -----
  await page.goto(studyUrl);
  await page.getByLabel('Ask participants how they feel during the tasks').uncheck();
  await page.getByRole('combobox', { name: 'Status' }).selectOption('active');
  await page
    .locator('form')
    .filter({ has: page.getByLabel('Consent text (Markdown)') })
    .getByRole('button', { name: 'Save changes' })
    .click();
  await page.getByRole('button', { name: 'Open and save' }).click();
  await expect(page.getByText('Study saved')).toBeVisible();
  await expect(estimation.getByRole('combobox', { name: 'Model' })).toBeDisabled();
  const joinCode = (await page.locator('.join-code').innerText()).trim();

  // ----- A student, whose every request is recorded -----
  const context = await browser.newContext();
  const student = await context.newPage();
  const requested: string[] = [];
  student.on('request', (request) => {
    requested.push(request.url());
  });
  const studentProblems = watchConsole(student);
  await student.goto('/join');
  await student.getByLabel('Study code').fill(joinCode);
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.getByLabel('I have read the text above and agree to take part.').check();
  await student.getByRole('button', { name: 'Join the study' }).click();
  await student.getByLabel('I have saved my code.').check();
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.getByRole('button', { name: 'Start the session' }).click();
  const chip = await student.locator('.participant-chip').innerText();
  const participantCode = /[PT]\d+/.exec(chip)?.[0] ?? 'no code';

  const run = student.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  const output = student.getByTestId('output');
  for (const n of [2001, 2002, 2003]) {
    await typeAtEnd(student, `\nprint(${String(n)})`);
    await student.keyboard.press('Control+Enter');
    await expect(output).toContainText(String(n));
  }

  // ----- The researcher sees the estimates while the student works -----
  await page.goto(studyUrl);
  await page.getByRole('link', { name: 'Sessions', exact: true }).click();
  await page.getByRole('link', { name: participantCode, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/sessions/${participantCode}-1$`));
  const sessionUrl = page.url();
  const lane = page.locator('.lane[data-lane="estimates"]');
  // The first estimate is made at the start of the session's second minute, the next a minute on.
  await expect(async () => {
    await page.goto(sessionUrl);
    await expect(lane.locator(':scope > span')).toHaveText(/^([2-9]|\d{2,})$/, { timeout: 2_000 });
  }).toPass({ timeout: 200_000, intervals: [5_000] });
  await expect(page.getByText('Estimates (never shown to the participant)')).toBeVisible();
  await page
    .getByRole('group', { name: 'Timeline' })
    .screenshot({ path: test.info().outputPath('timeline.png') });
  await page.getByRole('combobox', { name: 'Show' }).selectOption('state.estimate');
  const rows = page.locator('.event-list tbody tr');
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  // The service answered: each estimate has a state, not "unknown".
  for (const row of await rows.all()) {
    await expect(row).toContainText(/course-v1: (not )?struggling \(0\.\d\d\)/);
  }
  // Students never see estimates (the study's title, "Estimates …", is the only match allowed).
  await expect(student.getByText(/struggling|course-v1|state estimate/i)).toHaveCount(0);

  // ----- Solve and finish, so every event is sent -----
  await typeAtEnd(student, '\nminutes_per_day = hours_per_day * minutes_per_hour');
  await student.keyboard.press('Control+Enter');
  await expect(student.getByTestId('test-summary')).toHaveText(/^All \d+ tests passed$/);
  await student.getByRole('button', { name: 'Finish', exact: true }).click();
  await student.getByRole('button', { name: 'Finish the session' }).click();
  await expect(student.getByRole('heading', { name: 'Thank you!' })).toBeVisible({
    timeout: 30_000,
  });
  await context.close();

  // ----- The export: each estimate with its model, version and the features sent -----
  await page.goto(studyUrl);
  const text = await downloadExport(page);
  const estimates = records(text('events_state_estimate.csv'));
  expect(estimates.length).toBeGreaterThanOrEqual(2);
  for (const e of estimates) {
    expect(e).toMatchObject({ 'model.id': 'course-v1', 'model.synthetic': 'true' });
    expect(e['model.version']).toMatch(/^[0-9a-f]{12}$/);
    expect(['struggling', 'not_struggling']).toContain(e.state);
    expect(JSON.parse(e.features ?? '{}')).toHaveProperty('failedRuns5m');
  }

  // A course study's browser never asks for face or mouse code.
  expect(requested.filter((url) => LAB_CODE.test(url))).toEqual([]);
  expect([...researchProblems, ...studentProblems]).toEqual([]);
});
