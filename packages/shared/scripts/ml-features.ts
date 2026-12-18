/**
 * Writes services/ml/app/features.json, the ML service's copy of the feature allowlists in
 * src/ml.ts. With --check, fails instead if the copy is out of date (used in CI).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { BIOMETRIC_FEATURE_PATTERN, COURSE_FEATURES, LAB_FEATURES } from '../src/ml';

const target = fileURLToPath(new URL('../../../services/ml/app/features.json', import.meta.url));

// Python compiles the pattern with re.IGNORECASE; any other flag would change its meaning there.
if (BIOMETRIC_FEATURE_PATTERN.flags !== 'i') {
  throw new Error('BIOMETRIC_FEATURE_PATTERN may only use the i flag.');
}

const content = `${JSON.stringify(
  {
    generatedFrom: 'packages/shared/src/ml.ts by `pnpm ml:features`. Do not edit.',
    course: COURSE_FEATURES,
    lab: LAB_FEATURES,
    biometricPattern: BIOMETRIC_FEATURE_PATTERN.source,
  },
  null,
  2,
)}\n`;

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(target, 'utf8');
  } catch {
    // Missing counts as out of date.
  }
  if (current !== content) {
    console.error('services/ml/app/features.json is out of date. Run `pnpm ml:features`.');
    process.exit(1);
  }
  console.log('services/ml/app/features.json is up to date.');
} else {
  writeFileSync(target, content);
  console.log('Wrote services/ml/app/features.json.');
}
