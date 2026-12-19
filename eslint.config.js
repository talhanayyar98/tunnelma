// @ts-check
import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    'reference/**',
    // Written by a VS Code extension and ignored by git.
    '.github/modernize/**',
    '**/node_modules/**',
    '**/.next/**',
    '**/dist/**',
    '**/coverage/**',
    '**/playwright-report/**',
    '**/test-results/**',
    '**/next-env.d.ts',
    // The ML service's Python environment (services/ml).
    '**/.venv/**',
    // Pyodide's runtime, copied from node_modules by apps/web/scripts/copy-assets.mjs.
    'apps/web/public/pyodide/**',
    // The face worker bundle and MediaPipe's runtime, built by apps/web/scripts/face-assets.mjs.
    'apps/web/public/face/**',
  ]),
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    // Run by mongosh in the MongoDB container, which provides `db`.
    files: ['deploy/mongo/**/*.js'],
    languageOptions: { globals: { ...globals.node, db: 'readonly' } },
  },
  {
    // Served as is to the browser as a module worker.
    files: ['apps/web/public/runner/**/*.mjs'],
    languageOptions: { globals: globals.worker },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Exported functions declare their return types.
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Leaving out fields with a rest pattern, or naming a placeholder _x, is intended.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    ...nextPlugin.configs['core-web-vitals'],
    settings: { next: { rootDir: 'apps/web/' } },
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx', '**/e2e/**/*.ts', '**/*.config.ts'],
    rules: {
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
  prettier,
]);
