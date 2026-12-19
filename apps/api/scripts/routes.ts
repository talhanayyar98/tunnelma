// Writes the route list and the rate limits into the threat model: `pnpm routes`.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { withRouteTables } from '../src/route-list';

const file = path.resolve(import.meta.dirname, '../../../docs/security/threat-model.md');
writeFileSync(file, withRouteTables(readFileSync(file, 'utf8')));
console.log(`Wrote the route list into ${path.relative(process.cwd(), file)}.`);
