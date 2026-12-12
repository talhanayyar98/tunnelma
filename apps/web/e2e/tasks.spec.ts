/**
 * The task library: a researcher writes a task in the editor, "Test this task" passes, the task
 * is saved as tested, the preview shows it as students see it, and a change makes revision 2.
 * Then the task goes into a new task set.
 */
import { expect, test } from '@playwright/test';

import { E2E } from './env';

test('a researcher writes, tests, previews and versions a task, then puts it in a set', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto('/researcher/login');
  await page.getByLabel('Email').fill(E2E.email);
  await page.getByLabel('Password').fill(E2E.password);
  await page.getByRole('button', { name: 'Log in' }).click();

  await page.getByRole('link', { name: 'Tasks' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Adding up numbers' })).toBeVisible();

  // A new task starts from a small example that works; the id follows the title.
  await page.getByRole('link', { name: 'New task' }).click();
  const title = `Answer ${String(Date.now())}`;
  await page.getByLabel('Title').fill(title);
  const id = title.toLowerCase().replace(' ', '-');
  await expect(page.getByLabel('Id', { exact: true })).toHaveValue(id);

  await page.getByRole('button', { name: 'Test this task' }).click();
  const result = page.locator('.check-result');
  await expect(result).toContainText('Solution passes 1 of 1 tests', { timeout: 90_000 });
  await expect(result).toContainText('Passed. Saving records that this version passed.');

  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page).toHaveURL(`/researcher/tasks/${id}`);
  await expect(page.getByText('Revision 1:')).toBeVisible();
  await expect(page.locator('.check-state .pill')).toHaveText('tested');

  // The preview is the task view: the brief, and Run against the tests with the starter code.
  await page.getByRole('button', { name: 'Preview' }).click();
  const preview = page.getByRole('dialog', { name: 'Preview: the task as students see it' });
  await expect(preview.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({
    timeout: 60_000,
  });
  await preview.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(preview.getByTestId('test-summary')).toHaveText('Tests: 0 of 1 passed');
  await preview.getByRole('button', { name: 'Close preview' }).click();
  await expect(preview).toBeHidden();

  // Changing the description makes revision 2; the check still holds, as the code is the same.
  await page.getByLabel('Markdown', { exact: true }).fill('Write `answer()`: it returns 42.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved as revision 2')).toBeVisible();
  await expect(page.locator('.version-list li')).toHaveCount(2);
  await expect(page.locator('.check-state .pill')).toHaveText('tested');

  // The new task goes into a new task set.
  await page.getByRole('link', { name: 'Task sets' }).click();
  await page.getByRole('link', { name: 'New task set' }).first().click();
  await page.getByLabel('Title').fill(`Set for ${title}`);
  await page.getByRole('button', { name: title }).click();
  await expect(page.locator('.task-order li')).toHaveCount(1);
  await page.getByRole('button', { name: 'Create task set' }).click();
  await expect(page.getByText('Task set created')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: `Set for ${title}` })).toBeVisible();
});
