/**
 * The deploy check, against a running Tunnelma through its proxy (playwright.deploy.config.ts),
 * as the CI deploy job runs it on the production stack in deploy/. It needs an admin account,
 * made with create-researcher, in DEPLOY_EMAIL and DEPLOY_PASSWORD.
 *
 * `@deploy`: a researcher logs in over HTTPS, sets up a pair study and opens it; two students
 * work in the shared editor, whose live connection goes through the proxy, and finish; the
 * export downloads. `@restored`: after a backup was restored into an empty database, the study,
 * its group and their data are back.
 */
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { downloadExport, records, student, typeAtEnd, watchConsole } from './helpers';

const STUDY = 'Deploy check';
const TASK_SET = 'Deploy check tasks';

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}: see playwright.deploy.config.ts.`);
  return value;
}

async function logIn(page: Page): Promise<void> {
  await page.goto('/researcher/login');
  await page.getByLabel('Email').fill(setting('DEPLOY_EMAIL'));
  await page.getByLabel('Password').fill(setting('DEPLOY_PASSWORD'));
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/researcher$/);
}

test('a pair study runs from start to export on the deployed stack @deploy', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const researchProblems = watchConsole(page, /401/);
  // The proxy adds HSTS; the app's own headers pass through it.
  const home = (await page.request.get('/')).headers();
  expect(home['strict-transport-security']).toMatch(/max-age=\d+/);
  expect(home['content-security-policy']).toContain("frame-ancestors 'none'");
  await logIn(page);

  // Behind HTTPS the login cookie is Secure, and scripts cannot read it.
  const [login] = (await page.context().cookies()).filter((c) => c.name === 'tunnelma_login');
  expect(login).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax' });

  // ----- A task set, and a study whose one condition works in pairs -----
  await page.goto('/researcher/task-sets/new');
  await page.getByLabel('Title').fill(TASK_SET);
  await page.getByRole('button', { name: /^Minutes in a day/ }).click();
  await page.getByRole('button', { name: 'Create task set' }).click();
  await expect(page.getByText('Task set created')).toBeVisible();

  await page.goto('/researcher/studies/new');
  await page.getByLabel('Title').fill(STUDY);
  await page.getByRole('button', { name: 'Create the study' }).click();
  await expect(page).toHaveURL(/\/researcher\/studies\/deploy-check$/);
  const studyUrl = page.url();

  await page.getByRole('link', { name: 'Schedule', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Task set' })
    .selectOption({ label: `${TASK_SET} (1 tasks)` });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Schedule saved')).toBeVisible();

  await page.getByRole('link', { name: 'Conditions', exact: true }).click();
  const condition = page.getByRole('region', { name: 'No support' });
  await condition
    .getByRole('combobox', { name: 'Who works on the tasks' })
    .selectOption({ label: 'Pairs, in one shared editor' });
  await condition.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('No support saved')).toBeVisible();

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
  const joinCode = (await page.locator('.join-code').innerText()).trim();

  // ----- Two students form a pair and see each other's typing through the proxy -----
  const a = await student(browser, joinCode);
  const aProblems = watchConsole(a);
  await expect(a.getByRole('heading', { name: 'Waiting for your group' })).toBeVisible({
    timeout: 60_000,
  });
  const b = await student(browser, joinCode);
  const bProblems = watchConsole(b);
  for (const p of [a, b]) {
    await expect(p.getByText('Task 1 of 1')).toBeVisible({ timeout: 60_000 });
  }
  await typeAtEnd(a, '\n# from Violet');
  await expect(b.locator('.monaco-editor')).toContainText('# from Violet');

  await expect(a.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({
    timeout: 90_000,
  });
  await typeAtEnd(a, '\nminutes_per_day = hours_per_day * minutes_per_hour');
  await typeAtEnd(a, '\nprint(minutes_per_day)');
  await a.keyboard.press('Control+Enter');
  await expect(a.getByTestId('test-summary')).toHaveText('All 3 tests passed');
  await expect(b.getByTestId('output')).toContainText('Run by Violet');

  for (const p of [a, b]) {
    await p.getByRole('button', { name: 'Finish', exact: true }).click();
    await p.getByRole('button', { name: 'Finish the session' }).click();
    await expect(p.getByTestId('participant-code')).toBeVisible({ timeout: 30_000 });
  }

  // ----- The researcher sees the group, and the export has its work -----
  await page.goto(studyUrl);
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.getByRole('link', { name: 'G001' }).click();
  await expect(page.getByRole('region', { name: 'Members' })).toContainText('Amber');
  const text = await downloadExport(page);
  expect(records(text('groups.csv')).map((g) => [g.groupCode, g.size])).toEqual([['G001', '2']]);
  expect(records(text('events_code_run.csv')).length).toBeGreaterThan(0);

  expect([...aProblems, ...bProblems, ...researchProblems]).toEqual([]);
});

test('after a restore, the study and its data are back @restored', async ({ page }) => {
  const problems = watchConsole(page, /401/);
  await logIn(page);
  await page.getByRole('link', { name: STUDY }).click();
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.getByRole('link', { name: 'G001' }).click();
  await expect(page.getByRole('region', { name: 'Members' })).toContainText('Violet');
  await expect(page.getByRole('region', { name: 'Members' })).toContainText('Amber');
  const text = await downloadExport(page);
  expect(records(text('events_code_run.csv')).length).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});
