import { defineConfig, devices } from '@playwright/test';

// Locally the dev servers are started (or reused if already running). In CI the production
// builds are started, so `pnpm build` must run first. Both need MongoDB on 127.0.0.1:27018:
// `docker compose up -d mongo`.
const isCI = Boolean(process.env.CI);
const mode = isCI ? 'start' : 'dev';
const env = { NEXT_TELEMETRY_DISABLED: '1' };

export default defineConfig({
  testDir: './e2e',
  forbidOnly: isCI,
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
      reuseExistingServer: !isCI,
      env,
    },
    {
      command: `pnpm ${mode}`,
      url: 'http://127.0.0.1:3000',
      reuseExistingServer: !isCI,
      env,
    },
  ],
});
