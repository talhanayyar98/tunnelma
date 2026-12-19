/**
 * Creates a researcher account.
 *   pnpm --filter @tunnelma/api create-researcher --email ana@uni.fi --name "Ana" --role admin
 * On a server, inside the API container (the image has it bundled):
 *   docker compose -f deploy/compose.yml exec api node dist/create-researcher.cjs --email …
 * The password comes from RESEARCHER_PASSWORD, or a random one-time password is printed once,
 * which its owner replaces at first login.
 */
import { parseArgs } from 'node:util';

import { ResearcherRole } from '@tunnelma/shared';
import { z } from 'zod';

import { loadConfig } from '../src/config';
import { createDatabase, ensureIndexes, isDuplicateKey } from '../src/db';
import { generatePassword } from '../src/services/passwords';
import { createResearcher } from '../src/services/researchers';

const Args = z.object({
  email: z.email(),
  name: z.string().trim().min(1),
  role: ResearcherRole.default('researcher'),
});

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' } },
});
const args = Args.safeParse(values);
if (!args.success) {
  console.error(
    `Usage: create-researcher --email <email> --name <name> [--role admin|researcher|viewer]\n${z.prettifyError(args.error)}`,
  );
  process.exit(1);
}

// A function, not top-level await, so the script can be bundled as CommonJS for the image.
async function main(account: z.infer<typeof Args>): Promise<void> {
  const config = loadConfig();
  const database = createDatabase(config.MONGODB_URI);
  try {
    await ensureIndexes(database.collections);
    // A password made here is one-time: its owner chooses their own at first login (ADR 0020).
    const given = process.env.RESEARCHER_PASSWORD;
    const password = given ?? generatePassword();
    const researcher = await createResearcher(database.collections, {
      ...account,
      password,
      mustChangePassword: given === undefined,
    });
    console.log(`Created ${researcher.role} ${researcher.email}.`);
    if (given === undefined) {
      console.log(`One-time password (shown once; replaced at first login): ${password}`);
    }
  } catch (error) {
    console.error(isDuplicateKey(error) ? 'An account with this email already exists.' : error);
    process.exitCode = 1;
  } finally {
    await database.close();
  }
}

void main(args.data);
