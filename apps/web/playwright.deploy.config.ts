import { defineConfig, devices } from '@playwright/test';

/**
 * The deploy check (e2e/deploy.spec.ts) against a Tunnelma that is already running, such as the
 * production stack in deploy/: it starts no servers and loads no seed. For example
 *
 *   DEPLOY_URL=https://localhost DEPLOY_EMAIL=you@uni.fi DEPLOY_PASSWORD=… \
 *     pnpm --filter @tunnelma/web test:deploy --grep @deploy
 *
 * It creates a study called "Deploy check": run it on a test server, not one in use.
 */
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  testMatch: 'deploy.spec.ts',
  forbidOnly: isCI,
  workers: 1,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.DEPLOY_URL ?? 'https://localhost',
    // A test server's certificate comes from Caddy's own authority (TUNNELMA_TLS=internal).
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
