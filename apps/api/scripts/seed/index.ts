/**
 * Demo data: an admin account, a demo study (join code TRYME2, course mode, two conditions, three
 * sessions over the seven tasks, two questionnaires) and 16 synthetic participants, some of whom
 * drop out and one of whom withdraws; a pair-programming demo (join code TEAM22, two pair
 * conditions) with nine synthetic pairs and one participant who worked alone; and a lab demo (join
 * code CAMERA, lab mode, webcam and mouse features) with ten one-session participants.
 *
 *   pnpm seed                  add the demo data
 *   pnpm seed --reset          remove the synthetic data, then add it again
 *   pnpm seed --remove         remove the synthetic data and stop
 *   pnpm seed --training-data  also add the studies course-v1 and lab-v1 were trained on (96
 *                              participants each, closed; join codes FEAT26 and SENS26). Export
 *                              them and run pnpm ml:dataset (with --lab for the lab one).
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
import {
  DEMO_JOIN_CODE,
  LAB_DEMO_SPEC,
  LAB_JOIN_CODE,
  LAB_TRAINING_JOIN_CODE,
  LAB_TRAINING_SPEC,
  TRAINING_JOIN_CODE,
  TRAINING_SPEC,
  buildDemo,
  insertDemo,
  removeSynthetic,
} from './demo';
import { PAIRS_JOIN_CODE, buildPairsDemo, insertPairsDemo } from './pairs';

const { values } = parseArgs({
  options: {
    reset: { type: 'boolean', default: false },
    remove: { type: 'boolean', default: false },
    'training-data': { type: 'boolean', default: false },
    email: { type: 'string', default: 'admin@example.org' },
  },
});
const email = z.email().safeParse(values.email);
if (!email.success) {
  console.error('Usage: seed [--reset | --remove] [--training-data] [--email <admin email>]');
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
    const training = values['training-data'];
    const joinCodes = [
      DEMO_JOIN_CODE,
      PAIRS_JOIN_CODE,
      LAB_JOIN_CODE,
      ...(training ? [TRAINING_JOIN_CODE, LAB_TRAINING_JOIN_CODE] : []),
    ];
    for (const joinCode of joinCodes) {
      const taken = await c.studies.findOne({ joinCode });
      if (taken) {
        throw new Error(
          taken.synthetic
            ? 'The demo data is already there. Run `pnpm seed --reset` to make it again.'
            : `A real study already uses the join code ${joinCode}. Give it a new code first.`,
        );
      }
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
    const run = (code: string, tests: string) => runWithHarness(python, code, tests);
    const now = new Date();
    const demo = buildDemo({ researcherId: admin._id, tasks, run, now });
    await insertDemo(c, demo);
    const pairs = buildPairsDemo({ researcherId: admin._id, tasks, run, now });
    await insertPairsDemo(c, pairs);

    const conditionName = new Map(demo.conditions.map((c) => [c._id, c.name]));
    console.log(
      `Created "${demo.study.title}" (join code ${DEMO_JOIN_CODE}) with ${String(demo.participants.length)} synthetic participants:`,
    );
    for (const p of demo.participants) {
      const { code, conditionId, withdrawnAt } = p.participant;
      console.log(
        `  ${code}  ${p.plan.profile.padEnd(10)} ${conditionName.get(conditionId ?? '') ?? ''}${withdrawnAt ? '  withdrew; data deleted' : ''}`,
      );
      for (const s of p.sessions) {
        const { index, attempt, tasks } = s.session;
        console.log(
          `    session ${String(index)}${attempt > 1 ? ` (attempt ${String(attempt)})` : ''}  ${String(s.sim.solved)}/${String(tasks.length)} solved  ${String(s.sim.checkins).padStart(2)} check-ins  ${String(s.triggers).padStart(2)} triggers  ${String(s.hints).padStart(2)} hints  ${String(s.events.length).padStart(5)} events  ${s.sim.ending}`,
        );
      }
    }
    console.log(
      `Created "${pairs.study.title}" (join code ${PAIRS_JOIN_CODE}) with ${String(pairs.participants.length)} synthetic participants in ${String(pairs.groups.length)} pairs:`,
    );
    for (const line of pairs.summary) console.log(`  ${line}`);

    const lab = buildDemo({ researcherId: admin._id, tasks, run, now, spec: LAB_DEMO_SPEC });
    await insertDemo(c, lab);
    const windows = lab.participants
      .flatMap((p) => p.sessions)
      .flatMap((s) => s.sim.events)
      .filter((e) => e.type === 'signal.face' || e.type === 'signal.mouse').length;
    console.log(
      `Created "${lab.study.title}" (join code ${LAB_JOIN_CODE}) with ${String(lab.participants.length)} synthetic participants and ${String(windows)} signal windows.`,
    );

    if (training) {
      for (const spec of [TRAINING_SPEC, LAB_TRAINING_SPEC]) {
        const data = buildDemo({ researcherId: admin._id, tasks, run, now, spec });
        await insertDemo(c, data);
        const sessions = data.participants.flatMap((p) => p.sessions);
        const answered = sessions
          .flatMap((s) => s.sim.events)
          .filter((e) => e.type === 'checkin.response' && e.payload.outcome === 'answered').length;
        console.log(
          `Created "${data.study.title}" (closed) with ${String(data.participants.length)} synthetic participants, ${String(sessions.length)} sessions and ${String(answered)} answered check-ins.`,
        );
      }
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await database.close();
}
