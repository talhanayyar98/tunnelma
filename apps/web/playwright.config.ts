import { defineConfig, devices } from '@playwright/test';

import { E2E } from './e2e/env';

// The tests start their own servers on the e2e database and never reuse running ones, which
// would be on the dev database: stop `pnpm dev` first. Locally the dev servers are started; in CI
// the production builds, so `pnpm build` must run first. Both need MongoDB on 127.0.0.1:27018:
// `docker compose up -d mongo`.
const isCI = Boolean(process.env.CI);
const mode = isCI ? 'start' : 'dev';
const env = { NEXT_TELEMETRY_DISABLED: '1' };

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  forbidOnly: isCI,
  // One test at a time: the dev servers compile each page on its first visit, and tests running
  // side by side time out waiting for it. They also share the seeded demo study.
  workers: 1,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `pnpm --filter @tunnelma/api ${mode}`,
      url: 'http://127.0.0.1:4000/api/health',
      reuseExistingServer: false,
      // The fake model writes the generated hints: no key, no network, fixed replies.
      env: { ...env, MONGODB_URI: E2E.mongodbUri, LLM_FAKE: 'true' },
    },
    {
      command: `pnpm ${mode}`,
      url: 'http://127.0.0.1:3000',
      reuseExistingServer: false,
      env,
    },
  ],
});
