/**
 * Group sessions (Phase 3, step 4): two students wait for each other, then edit one shared
 * document, see each other's runs and move between tasks together. The study is set up through
 * the API; the researcher's screens for groups come later.
 */
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { DEFAULT_CONSENT_TEXT } from '@tunnelma/shared';

import { E2E } from './env';
import { watchConsole } from './helpers';

const TASKS = ['py-variables', 'py-loops'];

async function pairStudy(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/auth/login', {
    data: { email: E2E.email, password: E2E.password },
  });
  expect(login.ok()).toBe(true);
  const set = await request.post('/api/task-sets', {
    data: { title: `Pairs ${String(Date.now())}`, taskIds: TASKS },
  });
  const taskSetId = ((await set.json()) as { taskSet: { id: string } }).taskSet.id;
  const created = await request.post('/api/studies', {
    data: {
      title: `Pair study ${String(Date.now())}`,
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId, opensAt: null, minGapHours: null }],
    },
  });
  expect(created.ok()).toBe(true);
  const study = ((await created.json()) as { study: { id: string; joinCode: string } }).study;
  const conditions = await request.get(`/api/studies/${study.id}/conditions`);
  const [condition] = ((await conditions.json()) as { conditions: { id: string }[] }).conditions;
  const patched = await request.patch(`/api/conditions/${condition?.id ?? ''}`, {
    data: { groupSize: 2 },
  });
  expect(patched.ok()).toBe(true);
  const opened = await request.patch(`/api/studies/${study.id}`, { data: { status: 'active' } });
  expect(opened.ok()).toBe(true);
  return study.joinCode;
}

/** A student in their own browser context: joins and starts the session. */
async function student(browser: Browser, joinCode: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/join');
  await page.getByLabel('Study code').fill(joinCode);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('I have read the text above and agree to take part.').check();
  await page.getByRole('button', { name: 'Join the study' }).click();
  await page.getByLabel('I have saved my code.').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start the session' }).click();
  return page;
}

/** Types at the end of the code. Shortcuts use Control: the Chrome profile reports Windows. */
async function typeAtEnd(page: Page, text: string): Promise<void> {
  await page.locator('.monaco-editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(text);
}

test('two students wait for each other and then work on one shared document', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const joinCode = await pairStudy(request);

  const a = await student(browser, joinCode);
  const aProblems = watchConsole(a);
  await expect(a.getByRole('heading', { name: 'Waiting for your group' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(a.getByText('1 of 2 here')).toBeVisible();

  const b = await student(browser, joinCode);
  const bProblems = watchConsole(b);
  for (const page of [a, b]) {
    await expect(page.getByText('Task 1 of 2')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('list', { name: 'Your group' })).toContainText('You');
  }
  await expect(a.getByRole('list', { name: 'Your group' })).toContainText('Amber');
  await expect(b.getByRole('list', { name: 'Your group' })).toContainText('Violet');

  // Each types a line that the other sees, and sees where the other's cursor is.
  await typeAtEnd(a, '\n# from Violet');
  await expect(b.locator('.monaco-editor')).toContainText('# from Violet');
  await typeAtEnd(b, '\n# from Amber');
  await expect(a.locator('.monaco-editor')).toContainText('# from Amber');
  await expect(a.locator('.remote-head.remote-amber')).toBeVisible();

  // They chat both ways; each sees the other's message under the other's colour name.
  await a.getByLabel('Message to your group').fill('Shall I start?');
  await a.getByLabel('Message to your group').press('Enter');
  const bChat = b.getByRole('log', { name: 'Messages' });
  await expect(bChat).toContainText('Violet');
  await expect(bChat).toContainText('Shall I start?');
  await b.getByLabel('Message to your group').fill('Yes, go ahead');
  await b.getByRole('button', { name: 'Send' }).click();
  await expect(a.getByRole('log', { name: 'Messages' })).toContainText('Yes, go ahead');
  await expect(a.getByRole('log', { name: 'Messages' })).not.toContainText('Sending');

  // Undo takes back only one's own typing.
  await a.locator('.monaco-editor').click();
  await a.keyboard.press('Control+End');
  await a.keyboard.type('\n# undo me');
  await expect(b.locator('.monaco-editor')).toContainText('# undo me');
  await a.keyboard.press('Control+z');
  await expect(b.locator('.monaco-editor')).not.toContainText('# undo me');
  await expect(b.locator('.monaco-editor')).toContainText('# from Amber');

  // A run by one shows for both, and a full pass solves the task for both.
  await expect(a.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({
    timeout: 90_000,
  });
  await typeAtEnd(a, '\nminutes_per_day = hours_per_day * minutes_per_hour');
  await typeAtEnd(a, '\nprint(minutes_per_day)');
  await a.keyboard.press('Control+Enter');
  await expect(a.getByTestId('test-summary')).toHaveText('All 3 tests passed');
  await expect(b.getByTestId('output')).toContainText('Run by Violet');
  await expect(b.getByTestId('test-summary')).toHaveText('All 3 tests passed');
  await expect(b.getByRole('button', { name: 'Task 1: Minutes in a day (solved)' })).toBeVisible();

  // The task on screen is the group's.
  await b.getByRole('button', { name: 'Next task' }).click();
  for (const page of [a, b]) await expect(page.getByText('Task 2 of 2')).toBeVisible();
  await expect(a.getByText('Amber opened task 2')).toBeVisible();

  // When one finishes, the other sees it and can carry on.
  await a.getByRole('button', { name: 'Finish', exact: true }).click();
  await a.getByRole('button', { name: 'Finish the session' }).click();
  await expect(a.getByTestId('participant-code')).toBeVisible({ timeout: 30_000 });
  const bMembers = b.getByRole('list', { name: 'Your group' });
  await expect(bMembers.getByRole('listitem').filter({ hasText: 'Violet' })).toHaveAttribute(
    'data-state',
    'finished',
  );
  await typeAtEnd(b, '\n# still here');
  await expect(b.locator('.monaco-editor')).toContainText('# still here');

  // A reload shows the group's messages again (after the "leave this page?" question).
  b.once('dialog', (dialog) => void dialog.accept());
  await b.reload();
  await expect(b.getByRole('log', { name: 'Messages' })).toContainText('Shall I start?', {
    timeout: 60_000,
  });

  expect(aProblems).toEqual([]);
  expect(bProblems).toEqual([]);
});
