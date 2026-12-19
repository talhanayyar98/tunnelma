import path from 'node:path';

import { defineConfig, devices } from '@playwright/test';

import { E2E } from './e2e/env';

// The tests start their own servers on the e2e database and never reuse running ones, which
// would be on the dev database: stop `pnpm dev` and `pnpm ml:dev` first. Locally the dev servers
// are started; in CI the production builds, so `pnpm build` must run first. Both need MongoDB on
// 127.0.0.1:27018 (`docker compose up -d mongo`) and uv for the ML service.
const isCI = Boolean(process.env.CI);
const mode = isCI ? 'start' : 'dev';
// In CI the production build fixes EMBED_ORIGINS when it is built: the workflow sets the same.
const env = { NEXT_TELEMETRY_DISABLED: '1', EMBED_ORIGINS: E2E.embedOrigin };

export default defineConfig({
  testDir: './e2e',
  // The deploy check runs against a deployed stack: playwright.deploy.config.ts.
  testIgnore: 'deploy.spec.ts',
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
      // The ML service with the shipped models, without the training tools.
      command: 'uv run --no-default-groups uvicorn --factory app.main:create_app --port 4100',
      cwd: path.resolve(import.meta.dirname, '../../services/ml'),
      url: 'http://127.0.0.1:4100/health',
      reuseExistingServer: false,
    },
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
