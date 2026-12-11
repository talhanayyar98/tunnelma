/**
 * Writes docs/DATA_DICTIONARY.md from the Zod schemas.
 * With --check, fails instead if the file is out of date (used in CI).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { renderDataDictionary } from '../src/dictionary';

const target = fileURLToPath(new URL('../../../docs/DATA_DICTIONARY.md', import.meta.url));
const content = renderDataDictionary();

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(target, 'utf8');
  } catch {
    // Missing counts as out of date.
  }
  if (current !== content) {
    console.error('docs/DATA_DICTIONARY.md is out of date. Run `pnpm dictionary` and commit it.');
    process.exit(1);
  }
  console.log('docs/DATA_DICTIONARY.md is up to date.');
} else {
  writeFileSync(target, content);
  console.log('Wrote docs/DATA_DICTIONARY.md.');
}
