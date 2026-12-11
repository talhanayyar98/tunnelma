import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Unit tests only; e2e/ belongs to Playwright.
  test: { include: ['src/**/*.test.{ts,tsx}'] },
});
