import type { Server } from 'node:http';
import { createServer } from 'node:http';

import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { E2E } from './env';

/**
 * A course platform shows study pages in a frame (EMBED_ORIGINS, docs/integrations.md). The
 * platform is a stand-in page on the origin the tests allow. It needs a real server: Chrome lets
 * only a page it knows to be local frame a local address, and a page that Playwright makes up
 * has no address.
 */
let platform: Server | undefined;

test.beforeAll(async () => {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', E2E.embedOrigin).searchParams.get('path') ?? '/join';
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><title>Course</title><h1>Week 1</h1>
      <iframe title="Study" src="http://127.0.0.1:3000${path}" width="1000" height="700"></iframe>`);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(new URL(E2E.embedOrigin).port), '127.0.0.1', resolve);
  });
  platform = server;
});

test.afterAll(async () => {
  const server = platform;
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function coursePage(page: Page, path: string): Promise<void> {
  await page.goto(`${E2E.embedOrigin}/course?path=${encodeURIComponent(path)}`);
}

test('a course platform shows a study in a frame, and only participant pages', async ({
  page,
  request,
}) => {
  await coursePage(page, `/join/${E2E.joinCode}`);
  const study = page.frameLocator('iframe[title="Study"]');
  await expect(study.getByRole('heading', { name: E2E.studyTitle })).toBeVisible();
  await study.getByLabel('I have read the text above and agree to take part.').check();
  await study.getByRole('button', { name: 'Join the study' }).click();
  await expect(study.getByTestId('personal-code')).toHaveText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  for (const path of ['/join', `/join/${E2E.joinCode}`, '/study/demo-introductory-python']) {
    const csp = (await request.get(path)).headers()['content-security-policy'];
    expect(csp, path).toContain(`frame-ancestors ${E2E.embedOrigin}`);
  }
  // Researchers' pages can never be framed.
  for (const path of ['/', '/researcher', '/researcher/login']) {
    const csp = (await request.get(path)).headers()['content-security-policy'];
    expect(csp, path).toContain("frame-ancestors 'none'");
  }
});

test('a lab study in a frame opens in its own tab', async ({ page }) => {
  await coursePage(page, '/join/CAMERA');
  const study = page.frameLocator('iframe[title="Study"]');
  await expect(study.getByRole('heading', { name: 'Demo: lab session' })).toBeVisible();
  await expect(study.getByText('Open this study in its own tab')).toBeVisible();
  await expect(study.getByRole('button', { name: 'Join the study' })).toHaveCount(0);

  const [tab] = await Promise.all([
    page.waitForEvent('popup'),
    study.getByRole('link', { name: 'Open in a new tab' }).click(),
  ]);
  await expect(tab).toHaveURL(/\/join\/CAMERA$/);
  await expect(tab.getByRole('button', { name: 'Join the study' })).toBeVisible();
});

test('a lab participant who comes back inside a frame continues in a tab of their own', async ({
  browser,
  page,
}) => {
  // Joined earlier in a tab of its own, with mouse features on.
  const first = await browser.newContext();
  const own = await first.newPage();
  await own.goto('/join/CAMERA');
  await own.getByLabel('I agree that features of my mouse movements').check();
  await own.getByLabel('I have read the text above and agree to take part.').check();
  await own.getByRole('button', { name: 'Join the study' }).click();
  const personalCode = (await own.getByTestId('personal-code').innerText()).trim();
  await first.close();

  // Back through the course platform: the frame starts the session, then hands it to a tab.
  await coursePage(page, '/join?with=personal');
  const study = page.frameLocator('iframe[title="Study"]');
  await study.getByLabel('Personal code').fill(personalCode);
  await study.getByRole('button', { name: 'Continue' }).click();
  await study.getByRole('button', { name: 'Start the session' }).click();
  await expect(study.getByText('Open this study in its own tab')).toBeVisible();
  const [tab] = await Promise.all([
    page.waitForEvent('popup'),
    study.getByRole('link', { name: 'Open in a new tab' }).click(),
  ]);
  await expect(tab).toHaveURL(/\/study\/[^/]+\/session$/);

  // The tab does not share the frame's memory: the personal code continues the same session.
  await tab.goto('/join?with=personal');
  await tab.getByLabel('Personal code').fill(personalCode);
  await tab.getByRole('button', { name: 'Continue' }).click();
  await tab.getByRole('button', { name: 'Continue the session' }).click();
  await expect(tab.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({
    timeout: 90_000,
  });
});
