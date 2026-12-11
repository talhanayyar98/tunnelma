import { defineConfig } from 'vitest/config';

// Each test file starts its own app on a fresh database. When every package runs its tests at
// once (`pnpm check`), that setup can take longer than the default 10 s.
export default defineConfig({ test: { hookTimeout: 60_000 } });
