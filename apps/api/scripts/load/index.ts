/**
 * `pnpm load`: plays a class of students against a running Tunnelma, through the web server's
 * `/api` and live connection as browsers use them, and checks afterwards that every event
 * arrived once. By default 60 solo students and 20 pairs for 30 minutes (plan §6).
 *
 *   LOAD_EMAIL=you@uni.fi LOAD_PASSWORD=… pnpm load --url http://127.0.0.1:3000 --docker tunnelma-
 *
 * It needs a researcher account (LOAD_EMAIL, LOAD_PASSWORD) and creates a task set and two open
 * studies called "Load test …": run it on a test server, not one in use. Results go to the
 * terminal as Markdown, and with --out also as JSON. It exits with 1 if any event was lost,
 * refused or stored twice, or a student could not take part. For a server with a certificate
 * from a test authority, point NODE_EXTRA_CA_CERTS at that authority's certificate.
 */
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { loadTasks } from '@tunnelma/tasks';
import { installHarness, runWithHarness } from '@tunnelma/tasks/harness';
import { strFromU8, unzipSync } from 'fflate';
import { loadPyodide } from 'pyodide';

import { Random } from '../seed/random';
import { estimateOffset } from '../seed/simulate';
import { Client } from './client';
import { Ledger } from './ledger';
import { Metrics } from './metrics';
import { planClass, sessionMinutes } from './plan';
import type { Results } from './report';
import { problems, report } from './report';
import type { LoadStudy } from './setup';
import { createStudies, LOAD_SESSIONS, LOAD_TASKS, logIn } from './setup';
import { DockerStats, SelfStats } from './stats';
import type { Shared } from './student';
import { Student } from './student';
import type { ExportCheck } from './verify';
import { checkExport } from './verify';

const LIVE_VIEW_MS = 10_000;

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:3000' },
    minutes: { type: 'string', default: '30' },
    solo: { type: 'string', default: '60' },
    pairs: { type: 'string', default: '20' },
    arrival: { type: 'string', default: '2' },
    model: { type: 'string', default: 'course-v1' },
    resend: { type: 'string', default: '0.02' },
    seed: { type: 'string', default: '20261219' },
    docker: { type: 'string' },
    out: { type: 'string' },
  },
});

function number(name: string, value: string | undefined, min: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min)
    throw new Error(`--${name} must be a number of at least ${String(min)}.`);
  return n;
}

const log = (line: string): void => {
  console.log(`[${new Date().toTimeString().slice(0, 8)}] ${line}`);
};

async function main(): Promise<number> {
  const url = new URL(args.url).toString();
  const minutes = number('minutes', args.minutes, 0.5);
  const solo = Math.round(number('solo', args.solo, 0));
  const pairs = Math.round(number('pairs', args.pairs, 0));
  const arrivalMinutes = number('arrival', args.arrival, 0);
  const resendShare = number('resend', args.resend, 0);
  const seed = Math.round(number('seed', args.seed, 0));
  const model = args.model === 'none' ? null : args.model;
  const email = process.env.LOAD_EMAIL;
  const password = process.env.LOAD_PASSWORD;
  if (!email || !password)
    throw new Error('Set LOAD_EMAIL and LOAD_PASSWORD: a researcher account.');

  const metrics = new Metrics();
  const ledger = new Ledger();
  const client = new Client(url, metrics);
  const startedAt = new Date();
  log(
    `Load test against ${url}: ${String(solo)} solo students and ${String(pairs)} pairs for ${String(minutes)} min.`,
  );

  await client.json('/api/health');
  const cookie = await logIn(client, email, password);
  const stamp = startedAt.toISOString().slice(0, 16).replace('T', ' ');
  const studies = await createStudies(client, cookie, {
    stamp,
    model,
    solo: solo > 0,
    pairs: pairs > 0,
  });
  for (const study of [studies.solo, studies.pairs]) {
    if (study) log(`Opened "${study.title}" (join code ${study.joinCode}).`);
  }

  log('Loading Python to plan the sessions…');
  const python = await loadPyodide();
  installHarness(python);
  const bundled = new Map(loadTasks().map((t) => [t.id, t]));
  const tasks = LOAD_TASKS.flatMap((id) => bundled.get(id) ?? []);
  const plans = planClass({
    solo,
    pairs,
    arrivalMs: arrivalMinutes * 60_000,
    classMs: minutes * 60_000,
    sessions: LOAD_SESSIONS,
    tasks,
    soloStudy: studies.solo,
    pairStudy: studies.pairs,
    run: (code, tests) => runWithHarness(python, code, tests),
    seed,
  });
  const planned = sessionMinutes(plans);
  const sessions = plans.reduce((sum, p) => sum + p.sims.length, 0);
  log(
    `Planned ${String(sessions)} sessions for ${String(plans.length)} students; they last ${planned.median.toFixed(0)} min at the median (${planned.min.toFixed(0)}–${planned.max.toFixed(0)}).`,
  );

  const docker = args.docker ? new DockerStats(args.docker) : null;
  docker?.start();
  const self = new SelfStats();
  const classStart = performance.now() + 1_000;
  const endsAt = classStart + minutes * 60_000;
  const shared: Shared = {
    client,
    metrics,
    ledger,
    baseUrl: url,
    random: new Random(seed + 1),
    endsAt,
    resendShare,
    log,
  };

  let active = 0;
  const progress = setInterval(() => {
    const errors = metrics.routes().reduce((sum, r) => sum + r.summary.errors, 0);
    log(
      `${String(active)} students working; ${ledger.accepted.size.toLocaleString('en-US')} events stored; ${String(errors)} request errors.`,
    );
  }, 60_000);
  const watching = [studies.solo, studies.pairs].flatMap((study) =>
    study ? [watch(client, cookie, study, endsAt)] : [],
  );
  await Promise.all([
    ...plans.map(async (plan) => {
      const student = new Student(plan, shared);
      active += 1;
      await student.run(classStart);
      active -= 1;
    }),
    ...watching,
  ]);
  clearInterval(progress);
  docker?.stop();
  log('The class is over. Checking the exports…');

  const offsetMs = await serverOffset(client);
  const checks: Record<string, ExportCheck> = {};
  for (const [name, study] of [
    ['Solo study', studies.solo],
    ['Pair study', studies.pairs],
  ] as const) {
    if (!study) continue;
    const { bytes } = await client.request(`/api/studies/${study.id}/export`, {
      cookie,
      timeoutMs: 600_000,
    });
    const file = unzipSync(bytes)['events.jsonl'];
    if (!file) throw new Error(`The export of "${study.title}" has no events.jsonl.`);
    checks[name] = checkExport(strFromU8(file), ledger, study.id, offsetMs, bytes.length);
  }

  const results: Results = {
    url,
    startedAt: startedAt.toISOString(),
    minutes,
    solo,
    pairs,
    arrivalMinutes,
    plannedMinutes: planned,
    metrics,
    ledger,
    checks,
    containers: docker?.summary() ?? [],
    dockerProblem: docker?.problem ?? null,
    generator: self.summary(),
  };
  console.log(`\n${report(results)}\n`);
  if (args.out) {
    writeFileSync(
      args.out,
      `${JSON.stringify(
        {
          ...results,
          metrics: { routes: metrics.routes(), counters: metrics.counters() },
          ledger: {
            logged: ledger.logged.size,
            accepted: ledger.accepted.size,
            rejected: Object.fromEntries(ledger.rejected),
            resent: ledger.resent,
            firstDuplicates: ledger.firstDuplicates,
          },
        },
        null,
        2,
      )}\n`,
    );
    log(`Wrote ${args.out}.`);
  }
  const found = problems(results);
  for (const problem of found) log(`Problem: ${problem}`);
  return found.length > 0 ? 1 : 0;
}

/** A researcher with the study's live view open, as during a class: it refreshes every 10 s. */
async function watch(
  client: Client,
  cookie: string,
  study: LoadStudy,
  endsAt: number,
): Promise<void> {
  while (performance.now() < endsAt) {
    await client.json(`/api/studies/${study.id}/live`, { cookie }).catch(() => undefined);
    await delay(Math.min(LIVE_VIEW_MS, endsAt - performance.now()));
  }
}

/** The server's clock minus this machine's, from ten readings of `/api/time`. */
async function serverOffset(client: Client): Promise<number> {
  const readings: { offsetMs: number; rttMs: number }[] = [];
  for (let i = 0; i < 10; i += 1) {
    const sent = performance.timeOrigin + performance.now();
    const { serverTime } = await client.json<{ serverTime: number }>('/api/time');
    const back = performance.timeOrigin + performance.now();
    readings.push({ offsetMs: serverTime - (sent + back) / 2, rttMs: back - sent });
  }
  return estimateOffset(readings);
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
