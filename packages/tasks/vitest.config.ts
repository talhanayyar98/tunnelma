import { defineConfig } from 'vitest/config';

// Loading Pyodide takes a few seconds.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 120_000 } });
