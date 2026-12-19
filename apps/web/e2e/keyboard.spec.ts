/**
 * Keyboard only (Phase 5, step 6): a student goes from joining to finishing with Tab, Shift+Tab,
 * Enter, Space and the editor's own keys, never the mouse. In the editor Tab indents, so the
 * student switches it to move the focus with Ctrl+M, as the task view says. What appears away
 * from the focus (run results, the check-in, the hint) is read out by the live region.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { hintStudy, watchConsole } from './helpers';

/** Presses Tab (or Shift+Tab) until `target` has the focus; fails after `max` presses. */
async function tabTo(page: Page, target: Locator, back = false, max = 60): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  await expect(target, `${back ? 'Shift+Tab' : 'Tab'} reaches it`).toBeFocused();
}

test('a student takes part with the keyboard alone', async ({ page, request }) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  const study = await hintStudy(request, 'Keyboard');

  await page.goto('/join');
  await tabTo(page, page.getByLabel('Study code'));
  await page.keyboard.type(study.joinCode);
  await page.keyboard.press('Enter');

  await tabTo(page, page.getByLabel('I have read the text above and agree to take part.'));
  await page.keyboard.press('Space');
  await tabTo(page, page.getByRole('button', { name: 'Join the study' }));
  await page.keyboard.press('Enter');

  await tabTo(page, page.getByLabel('I have saved my code.'));
  await page.keyboard.press('Space');
  await tabTo(page, page.getByRole('button', { name: 'Continue' }));
  await page.keyboard.press('Enter');

  await tabTo(page, page.getByRole('button', { name: 'Start the session' }));
  await page.keyboard.press('Enter');

  // The questionnaire: arrow keys move along a scale.
  await tabTo(page, page.getByRole('radio', { name: /^1\b/ }));
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: '2' })).toBeChecked();
  await tabTo(page, page.getByRole('button', { name: 'Send' }));
  await page.keyboard.press('Enter');

  // ----- The task view -----
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  await expect(page.getByText('lets Tab leave the editor')).toBeVisible();
  const editor = page.getByRole('textbox', { name: /^Code editor\. Tab indents/ });
  await tabTo(page, editor);
  const announcer = page.getByTestId('announcer');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Control+Enter');
  await expect(announcer).toHaveText(/Tests: 0 of 3 passed/);
  // One run at a time: Ctrl+Enter does nothing while a run is going.
  const printed = page.getByTestId('output').locator('.terminal pre');
  for (const [line, output] of [
    ['print(1)', '1'],
    ['print(2)', '1\n2'],
  ] as const) {
    await expect(run).toBeEnabled();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(`\n${line}`);
    await page.keyboard.press('Control+Enter');
    await expect(printed).toHaveText(output);
  }
  // The third failed run brings a check-in and a hint, both read out.
  await expect(announcer).toContainText('Check-in: How are you feeling right now?');
  await expect(page.getByTestId('hint')).toBeVisible({ timeout: 30_000 });
  await expect(announcer).toContainText('New hint: You can multiply two variables with *.');

  // Tab indents until Ctrl+M; then it moves the focus on.
  await page.keyboard.press('Control+M');
  await expect(page.getByTestId('tab-moves-focus')).toHaveText('Tab moves focus');
  await expect(announcer).toHaveText(/Tab now moves the focus out of the editor\./);
  const checkin = page.getByTestId('checkin');
  await tabTo(page, checkin.getByRole('button', { name: 'Curious' }));
  await expect(checkin.getByRole('button', { name: 'Curious' })).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(checkin).toBeHidden();

  // The hint is in the task brief, before the editor.
  const helpful = page.getByTestId('hint').getByRole('button', { name: 'Helpful', exact: true });
  await tabTo(page, helpful, true);
  await page.keyboard.press('Enter');
  await expect(helpful).toHaveAttribute('aria-pressed', 'true');

  // Back to the editor to solve the task.
  await tabTo(page, editor);
  await expect(run).toBeEnabled();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nminutes_per_day = hours_per_day * minutes_per_hour');
  await page.keyboard.type('\nprint(minutes_per_day)');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByTestId('test-summary')).toHaveText('All 3 tests passed');
  await expect(announcer).toHaveText(/All 3 tests passed/);

  // Finish: the dialog takes the focus and keeps it.
  await tabTo(page, page.getByRole('button', { name: 'Finish', exact: true }), true);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('alertdialog', { name: 'Finish the session?' });
  await expect(dialog).toBeVisible();
  await tabTo(page, dialog.getByRole('button', { name: 'Finish the session' }));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('participant-code')).toBeVisible({ timeout: 30_000 });
  expect(problems).toEqual([]);
});
