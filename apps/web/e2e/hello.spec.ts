import { expect, test } from '@playwright/test';

import { E2E } from './env';

test('the home page loads and reaches the API and database', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Tunnelma' })).toBeVisible();
  await expect(page.getByTestId('connection-status')).toHaveText(
    'Connected: the API and the database are running.',
  );
  expect(errors).toEqual([]);
});

test('every page sends the security headers', async ({ request }) => {
  for (const path of ['/', '/join', '/researcher/login', '/study/demo-introductory-python']) {
    const headers = (await request.get(path)).headers();
    expect(headers['content-security-policy'], path).toContain("connect-src 'self'");
    // Participant pages may be framed by the course platform the tests allow (embed.spec.ts).
    const embeddable = path === '/join' || path.startsWith('/study/');
    expect(headers['content-security-policy'], path).toContain(
      `frame-ancestors ${embeddable ? E2E.embedOrigin : "'none'"}`,
    );
    // The camera for this site only (lab studies), on every page: Next changes pages in place.
    expect(headers['permissions-policy'], path).toBe(
      'camera=(self), microphone=(), geolocation=(), display-capture=()',
    );
    expect(headers['referrer-policy'], path).toBe('no-referrer');
    expect(headers['x-content-type-options'], path).toBe('nosniff');
  }
  // The face worker runs under its own, stricter policy.
  const face = (await request.get('/face/face-worker.js')).headers();
  expect(face['content-security-policy']).toMatch(/^default-src 'none'/);
  // The API sets its own: no page policy, never cached.
  const api = (await request.get('/api/health')).headers();
  expect(api['content-security-policy']).toBeUndefined();
  expect(api['cache-control']).toBe('no-store');
  expect(api['x-content-type-options']).toBe('nosniff');
});
