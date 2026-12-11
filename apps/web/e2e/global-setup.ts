import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { E2E } from './env';

/** Makes the demo study again in the e2e database; this also removes what earlier runs added. */
export default function globalSetup(): void {
  execFileSync('pnpm', ['--filter', '@tunnelma/api', '--silent', 'seed', '--reset'], {
    cwd: path.resolve(import.meta.dirname, '../../..'),
    env: { ...process.env, MONGODB_URI: E2E.mongodbUri, RESEARCHER_PASSWORD: E2E.password },
    stdio: 'inherit',
  });
}
