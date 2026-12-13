/**
 * Phase 3 "done when": a researcher sets up a pair condition with every collaboration script
 * shown (roles swapping every minute, explain before run, turn-taking) and opens the study. Two
 * students form a pair, type and chat; the turn-taking prompt, the explain-before-run prompt with
 * "Run now" and a role swap reach them. The researcher then sees the group with a lane per member
 * and exports data that names who did what.
 */
import { expect, test } from '@playwright/test';

import { downloadExport, logIn, records, student, typeAtEnd, watchConsole } from './helpers';

test('a pair works with all three scripts, and the export says who did what', async ({
  page,
  browser,
}) => {
  test.setTimeout(420_000);
  const researchProblems = watchConsole(page, /401/);
  await logIn(page);
  const stamp = String(Date.now());

  // ----- A task set and a study whose one condition works in pairs -----
  await page.goto('/researcher/task-sets/new');
  await page.getByLabel('Title').fill(`Pair tasks ${stamp}`);
  await page.getByRole('button', { name: /^Minutes in a day/ }).click();
  await page.getByRole('button', { name: 'Create task set' }).click();
  await expect(page.getByText('Task set created')).toBeVisible();

  await page.goto('/researcher/studies/new');
  await page.getByLabel('Title').fill(`Pairs ${stamp}`);
  await page.getByRole('button', { name: 'Create the study' }).click();
  await expect(page).toHaveURL(new RegExp(`/researcher/studies/pairs-${stamp}$`));
  const studyUrl = page.url();

  await page.getByRole('link', { name: 'Schedule', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Task set' })
    .selectOption({ label: `Pair tasks ${stamp} (1 tasks)` });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Schedule saved')).toBeVisible();

  await page.getByRole('link', { name: 'Conditions', exact: true }).click();
  const condition = page.getByRole('region', { name: 'No support' });
  await condition
    .getByRole('combobox', { name: 'Who works on the tasks' })
    .selectOption({ label: 'Pairs, in one shared editor' });
  await condition.getByLabel('Driver and navigator roles').check();
  await condition.getByLabel('Swap every (min)').fill('1');
  await condition.getByRole('combobox', { name: 'Explain before a run' }).selectOption('show');
  await condition.getByRole('combobox', { name: 'Turn-taking nudge' }).selectOption('show');
  await condition.getByLabel('of at least (characters)').fill('40');
  await condition.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('No support saved')).toBeVisible();
  // Groups form in the waiting room, the default.
  await expect(page.getByRole('region', { name: 'Groups' })).toBeVisible();

  await page.goto(studyUrl);
  await page.getByRole('combobox', { name: 'Status' }).selectOption('active');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('button', { name: 'Open and save' }).click();
  await expect(page.getByText('Study saved')).toBeVisible();
  const joinCode = (await page.locator('.join-code').innerText()).trim();

  // ----- Two students form a pair; Violet drives first -----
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
  await expect(a.getByLabel('Prompt: Roles')).toContainText('You type (driver)');
  await expect(b.getByLabel('Prompt: Roles')).toContainText('Violet types (driver)');

  // Each types a line the other sees, and they chat both ways.
  await typeAtEnd(a, '\n# from Violet');
  await expect(b.locator('.monaco-editor')).toContainText('# from Violet');
  await typeAtEnd(b, '\n# from Amber');
  await expect(a.locator('.monaco-editor')).toContainText('# from Amber');
  await a.getByLabel('Message to your group').fill('Shall I start?');
  await a.getByLabel('Message to your group').press('Enter');
  await expect(b.getByRole('log', { name: 'Messages' })).toContainText('Shall I start?');
  await b.getByLabel('Message to your group').fill('Yes, go ahead');
  await b.getByLabel('Message to your group').press('Enter');
  await expect(a.getByRole('log', { name: 'Messages' })).toContainText('Yes, go ahead');

  // Violet types a long stretch alone: both get the turn-taking nudge.
  await typeAtEnd(a, '\n# Violet keeps typing this long comment alone for a while');
  for (const p of [a, b]) {
    await expect(p.getByLabel('Prompt: Take turns')).toBeVisible({ timeout: 30_000 });
  }

  // Violet runs: both are asked to explain first, and "Run now" runs the code.
  await expect(a.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({
    timeout: 90_000,
  });
  await typeAtEnd(a, '\nminutes_per_day = hours_per_day * minutes_per_hour');
  await typeAtEnd(a, '\nprint(minutes_per_day)');
  await a.keyboard.press('Control+Enter');
  const explain = a.getByLabel('Prompt: Before you run');
  await expect(explain).toContainText('tell each other what you expect');
  await expect(explain).toContainText('You pressed Run');
  await expect(b.getByLabel('Prompt: Before you run')).toContainText('Violet pressed Run');
  // The Run button now reads "Run now" too.
  await expect(a.getByRole('button', { name: 'Run now' })).toHaveCount(2);
  await explain.getByRole('button', { name: 'Run now' }).click();
  await expect(a.getByTestId('test-summary')).toHaveText('All 3 tests passed');
  await expect(b.getByTestId('output')).toContainText('Run by Violet');
  await expect(b.getByRole('button', { name: 'Task 1: Minutes in a day (solved)' })).toBeVisible();

  // After a minute together, the roles swap.
  await expect(a.getByLabel('Prompt: Roles')).toContainText('Swap roles', { timeout: 120_000 });
  await expect(a.getByLabel('Prompt: Roles')).toContainText('Amber types (driver)');
  await expect(b.getByLabel('Prompt: Roles')).toContainText('Swap roles: You type (driver)');

  for (const p of [a, b]) {
    await p.getByRole('button', { name: 'Finish', exact: true }).click();
    await p.getByRole('button', { name: 'Finish the session' }).click();
    await expect(p.getByTestId('participant-code')).toBeVisible({ timeout: 30_000 });
  }

  // ----- The researcher's group page: shared lanes and a lane per member -----
  await page.goto(studyUrl);
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.getByRole('link', { name: 'G001' }).click();
  await expect(page.getByRole('heading', { name: 'Group G001' })).toBeVisible();
  const lanes = page.locator('.timeline .lane');
  await expect(lanes.filter({ hasText: 'Chat' })).toHaveCount(1);
  await expect(lanes.filter({ hasText: 'Prompts' })).toHaveCount(1);
  await expect(page.locator('.timeline .lane[data-colour]')).toHaveCount(2);
  const members = page.getByRole('region', { name: 'Members' });
  await expect(members).toContainText('Violet');
  await expect(members).toContainText('Amber');
  await expect(page.getByRole('region', { name: 'Chat' })).toContainText('Yes, go ahead');

  // ----- The export: who did what, every script, and the group tables -----
  const text = await downloadExport(page);
  const groups = records(text('groups.csv'));
  expect(groups.map((g) => [g.groupCode, g.size])).toEqual([['G001', '2']]);
  const memberRows = records(text('group_members.csv'));
  const idOf = (label: string): string =>
    memberRows.find((m) => m.label === label)?.participantId ?? 'missing';
  const violet = idOf('Violet');
  const amber = idOf('Amber');
  expect(violet).not.toBe(amber);

  // What each member typed, from their own code.edit events: every keystroke is one change.
  const typed = new Map<string, string>();
  for (const row of records(text('events_code_edit.csv'))) {
    const changes = JSON.parse(row.changes ?? '[]') as { inserted: string }[];
    const id = row.participantId ?? '';
    typed.set(id, (typed.get(id) ?? '') + changes.map((c) => c.inserted).join(''));
  }
  expect([...typed.keys()].sort()).toEqual([violet, amber].sort());
  expect(typed.get(violet)).toContain('# from Violet');
  expect(typed.get(violet)).toContain('minutes_per_day = hours_per_day * minutes_per_hour');
  expect(typed.get(amber)).toContain('# from Amber');
  expect(typed.get(amber)).not.toContain('Violet');
  expect(new Set(records(text('events_code_run.csv')).map((r) => r.participantId))).toEqual(
    new Set([violet]),
  );
  const chat = records(text('events_chat_message.csv'));
  expect(chat.map((m) => [m.participantId, m.text])).toEqual([
    [violet, 'Shall I start?'],
    [amber, 'Yes, go ahead'],
  ]);
  // Every script fired, and its trigger is in both members' sessions.
  const triggers = records(text('events_script_trigger.csv'));
  for (const script of ['role_swap', 'explain_before_run', 'turn_taking']) {
    const rows = triggers.filter((t) => t.script === script);
    expect(rows.length, script).toBeGreaterThan(0);
    const first = rows.filter((t) => t.triggerId === rows[0]?.triggerId);
    expect(new Set(first.map((t) => t.participantId)), script).toEqual(new Set([violet, amber]));
  }
  const shown = records(text('events_script_shown.csv'));
  expect(new Set(shown.map((s) => s.participantId))).toEqual(new Set([violet, amber]));

  expect(aProblems).toEqual([]);
  expect(bProblems).toEqual([]);
  expect(researchProblems).toEqual([]);
});
