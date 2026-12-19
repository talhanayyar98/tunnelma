/**
 * A Finnish study (Phase 5, step 5): a student whose browser asks for English joins a study whose
 * participants see Finnish. The join page follows the browser; from the consent page to the
 * thank-you page everything is in the study's language, and the check-in's reason is logged as
 * it was shown.
 */
import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  defaultCheckinConfig,
  defaultConsentText,
  DISCLOSURE,
  sessionTitle,
} from '@tunnelma/shared';

import { E2E } from './env';
import { watchConsole } from './helpers';

const REASON = '3 epäonnistunutta suoritusta 2 min sisällä';

async function finnishStudy(
  request: APIRequestContext,
): Promise<{ id: string; slug: string; joinCode: string }> {
  const login = await request.post('/api/auth/login', {
    data: { email: E2E.email, password: E2E.password },
  });
  expect(login.ok()).toBe(true);
  const set = await request.post('/api/task-sets', {
    data: { title: `Finnish ${String(Date.now())}`, taskIds: ['py-variables'] },
  });
  const taskSetId = ((await set.json()) as { taskSet: { id: string } }).taskSet.id;
  const created = await request.post('/api/studies', {
    data: {
      title: `Suomenkielinen tutkimus ${String(Date.now())}`,
      mode: 'course',
      language: 'fi',
      consentText: defaultConsentText('fi'),
      schedule: [{ title: sessionTitle(1, 'fi'), taskSetId, opensAt: null, minGapHours: null }],
    },
  });
  expect(created.ok()).toBe(true);
  const study = (
    (await created.json()) as {
      study: { id: string; slug: string; joinCode: string; language: string };
    }
  ).study;
  expect(study.language).toBe('fi');
  const opened = await request.patch(`/api/studies/${study.id}`, {
    data: { status: 'active', checkins: { ...defaultCheckinConfig('fi'), sliders: true } },
  });
  expect(opened.ok()).toBe(true);
  return study;
}

test('a student takes part in a Finnish study from joining to finishing', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const study = await finnishStudy(request);
  const context = await browser.newContext({ locale: 'en-GB' });
  const page = await context.newPage();
  const problems = watchConsole(page);
  const lang = page.locator('html');

  // Before the study is known, the browser's language.
  await page.goto('/join');
  await expect(page.getByRole('heading', { name: 'Join a study' })).toBeVisible();
  await page.getByLabel('Study code').fill(study.joinCode);
  await page.getByRole('button', { name: 'Continue' }).click();

  // From the consent page on, the study's.
  await expect(page.getByRole('region', { name: 'Lyhyesti' })).toContainText(
    DISCLOSURE.fi.notRecorded[0] ?? '',
  );
  await expect(lang).toHaveAttribute('lang', 'fi');
  await expect(page).toHaveTitle('Suostumus · Tunnelma');
  await expect(page.getByRole('heading', { name: 'Tietoa tutkimuksesta' })).toBeVisible();
  await page.getByLabel('Olen lukenut yllä olevan tekstin ja suostun osallistumaan.').check();
  await page.getByRole('button', { name: 'Liity tutkimukseen' }).click();

  await expect(page.getByRole('heading', { name: 'Henkilökohtainen koodisi' })).toBeVisible();
  await page.getByLabel('Olen tallentanut koodini.').check();
  await page.getByRole('button', { name: 'Jatka' }).click();

  await expect(page).toHaveURL(new RegExp(`/study/${study.slug}$`));
  await expect(page).toHaveTitle('Istuntosi · Tunnelma');
  await page.getByRole('button', { name: 'Aloita istunto' }).click();

  await expect(page.getByText('Tehtävä 1/1')).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveTitle('Tehtävät · Tunnelma');
  const run = page.getByRole('button', { name: 'Suorita', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  // Monaco's own role description is said in Finnish too.
  const editorInput = page.getByRole('textbox', { name: 'Koodieditori' });
  await expect(editorInput).toHaveAttribute('aria-roledescription', 'editori');

  // Three failed runs bring a check-in, worded and explained in Finnish.
  const editor = page.locator('.monaco-editor');
  await run.click();
  await expect(page.getByTestId('test-summary')).toHaveText('Testit: 0/3 läpäisty');
  for (const line of ['print(1)', 'print(2)']) {
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(`\n${line}`);
    await page.keyboard.press('Control+Enter');
    await expect(page.getByTestId('output')).toContainText(line === 'print(1)' ? '1' : '1\n2');
  }
  const card = page.getByTestId('checkin');
  await expect(card).toContainText('Miltä sinusta tuntuu juuri nyt?');
  await expect(card).toContainText(`Miksi nyt: ${REASON}.`);
  await card.getByRole('button', { name: 'Utelias' }).click();
  await card.getByLabel('Epämiellyttävä … miellyttävä').fill('7');
  await card.getByRole('button', { name: 'Lähetä' }).click();
  await expect(card).toBeHidden();

  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nminutes_per_day = hours_per_day * minutes_per_hour');
  await page.keyboard.type('\nprint(minutes_per_day)');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByTestId('test-summary')).toHaveText('Kaikki 3 testiä läpäisty');

  await page.getByRole('button', { name: 'Lopeta', exact: true }).click();
  await expect(page.getByRole('alertdialog', { name: 'Lopetetaanko istunto?' })).toBeVisible();
  await page.getByRole('button', { name: 'Lopeta istunto' }).click();

  await expect(page.getByRole('heading', { name: 'Kiitos!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Istuntosi on valmis, ja työsi on tallennettu.')).toBeVisible();
  await expect(page).toHaveTitle('Kiitos · Tunnelma');
  await expect(lang).toHaveAttribute('lang', 'fi');
  const code = (await page.getByTestId('participant-code').innerText()).trim();

  // The reason is logged as the student saw it.
  const events = await request.get(`/api/studies/${study.id}/sessions/${code}-1/events`);
  expect(events.ok()).toBe(true);
  expect(JSON.stringify(await events.json())).toContain(REASON);
  expect(problems).toEqual([]);
  await context.close();
});
