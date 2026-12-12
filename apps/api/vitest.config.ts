import { defineConfig } from 'vitest/config';

// Each test file starts its own app on a fresh database, and many tests make dozens of database
// round trips or hash passwords. When every package runs its tests at once (`pnpm check`), the
// setup can take longer than the default 10 s and a test longer than the default 5 s.
export default defineConfig({ test: { hookTimeout: 60_000, testTimeout: 30_000 } });
