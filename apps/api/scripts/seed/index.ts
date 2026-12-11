/**
 * Demo data: an admin account, a demo study (join code TRYME2, course mode, all 7 tasks) and 12
 * synthetic participants with one session each.
 *
 *   pnpm seed            add the demo data
 *   pnpm seed --reset    remove the synthetic data, then add it again
 *   pnpm seed --remove   remove the synthetic data and stop
 *
 * Everything it makes is marked `synthetic: true`. The admin account is admin@example.org unless
 * --email says otherwise; its password comes from RESEARCHER_PASSWORD, or a random one is printed
 * once. An existing account with that email is used as it is.
 */
import { parseArgs } from 'node:util';

import { loadTasks } from '@tunnelma/tasks';
import { installHarness, runWithHarness } from '@tunnelma/tasks/harness';
import { loadPyodide } from 'pyodide';
import { z } from 'zod';

import { loadConfig } from '../../src/config';
import { createDatabase } from '../../src/db';
import { prepareDatabase } from '../../src/db/migrations';
import { generatePassword } from '../../src/services/passwords';
import { createResearcher } from '../../src/services/researchers';
import { DEMO_JOIN_CODE, DEMO_TASKS, buildDemo, insertDemo, removeSynthetic } from './demo';

const { values } = parseArgs({
  options: {
    reset: { type: 'boolean', default: false },
    remove: { type: 'boolean', default: false },
    email: { type: 'string', default: 'admin@example.org' },
  },
});
const email = z.email().safeParse(values.email);
if (!email.success) {
  console.error('Usage: seed [--reset | --remove] [--email <admin email>]');
  process.exit(1);
}

const config = loadConfig();
const database = createDatabase(config.MONGODB_URI);
const c = database.collections;
// The demo's sessions use the bundled tasks, which the first migration puts in the database.
const bundledTasks = loadTasks(config.TASKS_DIR);
try {
  await prepareDatabase(c, bundledTasks);

  if (values.reset || values.remove) {
    const removed = await removeSynthetic(c);
    console.log(
      `Removed ${String(removed.studies)} synthetic studies, ${String(removed.participants)} participants, ${String(removed.sessions)} sessions and ${String(removed.events)} events.`,
    );
  }

  if (!values.remove) {
    const taken = await c.studies.findOne({ joinCode: DEMO_JOIN_CODE });
    if (taken) {
      throw new Error(
        taken.synthetic
          ? 'The demo data is already there. Run `pnpm seed --reset` to make it again.'
          : `A real study already uses the join code ${DEMO_JOIN_CODE}. Give it a new code first.`,
      );
    }

    let admin = await c.researchers.findOne({ email: email.data.toLowerCase() });
    if (admin) {
      console.log(`Using the existing account ${admin.email}.`);
    } else {
      const password = process.env.RESEARCHER_PASSWORD ?? generatePassword();
      admin = await createResearcher(c, {
        email: email.data,
        name: 'Admin',
        role: 'admin',
        password,
      });
      console.log(`Created the admin account ${admin.email}.`);
      if (!process.env.RESEARCHER_PASSWORD) console.log(`Password (shown once): ${password}`);
    }

    console.log('Loading Python…');
    const python = await loadPyodide();
    installHarness(python);
    const tasks = new Map(bundledTasks.map((task) => [task.id, task]));
    const demo = buildDemo({
      researcherId: admin._id,
      tasks,
      run: (code, tests) => runWithHarness(python, code, tests),
      now: new Date(),
    });
    await insertDemo(c, demo);

    console.log(
      `Created "${demo.study.title}" (join code ${DEMO_JOIN_CODE}) with ${String(demo.participants.length)} synthetic sessions:`,
    );
    for (const p of demo.participants) {
      console.log(
        `  ${p.participant.code}  ${p.persona.profile.padEnd(10)} ${String(p.sim.solved)}/${String(DEMO_TASKS.length)} solved  ${String(p.sim.checkins).padStart(2)} check-ins  ${String(p.events.length).padStart(5)} events  ${p.sim.ending}`,
      );
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await database.close();
}
