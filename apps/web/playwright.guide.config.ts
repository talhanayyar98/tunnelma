import { defineConfig, devices } from '@playwright/test';

/**
 * Takes the researcher guide's screenshots (docs/guide/images/) from the demo data, so they can be
 * taken again whenever the pages change. It starts no servers: run Tunnelma on a database of its
 * own, with the demo seeded, for example
 *
 *   export MONGODB_URI=mongodb://127.0.0.1:27018/tunnelma_guide
 *   RESEARCHER_PASSWORD=guide-only pnpm seed --reset
 *   pnpm build && (cd apps/api && node dist/index.cjs) & (cd apps/web && pnpm start) &
 *   GUIDE_PASSWORD=guide-only pnpm --filter @tunnelma/web guide:screenshots
 *
 * It joins the demo study as a participant: use a database you can throw away.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'guide-screenshots.ts',
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.GUIDE_URL ?? 'http://127.0.0.1:3000',
    viewport: { width: 1280, height: 800 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
