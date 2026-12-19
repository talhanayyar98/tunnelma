/** The load test's results as Markdown, for the terminal and for docs/scale-test.md. */
import type { Ledger } from './ledger';
import type { Metrics, Summary } from './metrics';
import type { ContainerSummary } from './stats';
import type { ExportCheck } from './verify';

export interface Results {
  url: string;
  startedAt: string;
  minutes: number;
  solo: number;
  pairs: number;
  arrivalMinutes: number;
  plannedMinutes: { median: number; min: number; max: number };
  metrics: Metrics;
  ledger: Ledger;
  checks: Record<string, ExportCheck>;
  containers: ContainerSummary[];
  dockerProblem: string | null;
  generator: { cpuAvg: number; lagP99Ms: number; lagMaxMs: number; rssMiB: number };
}

const ms = (n: number): string => (n < 10 ? n.toFixed(1) : String(Math.round(n)));
const int = (n: number): string => Math.round(n).toLocaleString('en-US');

function latencyRow(name: string, s: Summary): string {
  return `| ${name} | ${int(s.count)} | ${int(s.errors)} | ${ms(s.p50)} | ${ms(s.p95)} | ${ms(s.p99)} | ${ms(s.max)} |`;
}

/** The data problems the test looks for; any of them fails it. */
export function problems(results: Results): string[] {
  const { ledger, metrics, checks } = results;
  const found: string[] = [];
  for (const [study, check] of Object.entries(checks)) {
    if (check.lost > 0) found.push(`${study}: ${String(check.lost)} accepted events are missing`);
    if (check.unknown > 0) found.push(`${study}: ${String(check.unknown)} unknown student events`);
    if (check.repeatedSeq > 0) {
      found.push(`${study}: ${String(check.repeatedSeq)} student events stored twice`);
    }
    if (check.repeatedServer > 0) {
      found.push(`${study}: ${String(check.repeatedServer)} server events stored twice`);
    }
  }
  for (const [reason, n] of ledger.rejected) found.push(`${String(n)} events refused: ${reason}`);
  if (ledger.resent.accepted > 0) {
    found.push(`${String(ledger.resent.accepted)} events sent twice were accepted twice`);
  }
  const stopped = metrics.counter('students who stopped on an error');
  if (stopped > 0) found.push(`${String(stopped)} students stopped on an error`);
  const unsent = metrics.counter('events never sent');
  if (unsent > 0) found.push(`${String(unsent)} events could not be sent`);
  return found;
}

export function report(results: Results): string {
  const { metrics, ledger, checks } = results;
  const lines: string[] = [];
  const studies = Object.keys(checks);
  lines.push(
    `Against ${results.url}, from ${results.startedAt}: ${String(results.solo)} solo students and ${String(results.pairs)} pairs (${String(results.solo + results.pairs * 2)} students) for ${String(results.minutes)} minutes, arriving over the first ${String(results.arrivalMinutes)}. Planned sessions last ${results.plannedMinutes.median.toFixed(0)} minutes at the median (${results.plannedMinutes.min.toFixed(0)}–${results.plannedMinutes.max.toFixed(0)}).`,
    '',
    '### Requests',
    '',
    'Through the web server, as browsers send them. Times in ms, to the whole answer.',
    '',
    '| Route | Requests | Errors | Median | 95th | 99th | Max |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  const routes = metrics.routes();
  for (const { route, summary } of routes) lines.push(latencyRow(`\`${route}\``, summary));
  const errors = routes.filter((r) => r.summary.errors > 0);
  if (errors.length > 0) {
    lines.push('', 'Errors by kind:', '');
    for (const { route, errors: kinds } of errors) {
      const list = Object.entries(kinds).map(([kind, n]) => `${kind} × ${String(n)}`);
      lines.push(`- \`${route}\`: ${list.join(', ')}`);
    }
  }

  lines.push(
    '',
    '### Events',
    '',
    `| | ${studies.join(' | ')} |`,
    `| --- |${studies.map(() => ' ---: |').join('')}`,
  );
  const all = Object.values(checks);
  const row = (name: string, value: (c: ExportCheck) => string): void => {
    lines.push(`| ${name} | ${all.map(value).join(' | ')} |`);
  };
  row('Sessions', (c) => int(c.sessions));
  row('Events in the export', (c) => int(c.events));
  row('from students', (c) => int(c.fromStudents));
  row('from the server', (c) => int(c.fromServer));
  row('Accepted but missing', (c) => int(c.lost));
  row('Student events stored twice', (c) => int(c.repeatedSeq));
  row('Server events stored twice', (c) => int(c.repeatedServer));
  row('Student events no student logged', (c) => int(c.unknown));
  row('Stored though the answer was lost', (c) => int(c.storedWithoutAnswer));
  row('Logged → stored, median ms', (c) => ms(c.loggedToStored.p50));
  row('Logged → stored, 95th / 99th / max ms', (c) => {
    const s = c.loggedToStored;
    return `${ms(s.p95)} / ${ms(s.p99)} / ${ms(s.max)}`;
  });
  row('Batch sent → stored, median / 99th ms', (c) => {
    const s = c.sentToStored;
    return `${ms(s.p50)} / ${ms(s.p99)}`;
  });
  row('Events per session', (c) => int(c.events / Math.max(1, c.sessions)));
  row('Export (zip), KiB', (c) => int(c.exportBytes / 1_024));
  row('Export per session, KiB', (c) =>
    (c.exportBytes / 1_024 / Math.max(1, c.sessions)).toFixed(1),
  );
  lines.push(
    '',
    `Batches sent a second time on purpose: ${int(ledger.resent.duplicate)} events answered "duplicate", ${int(ledger.resent.accepted)} accepted again. Events refused: ${int([...ledger.rejected.values()].reduce((a, b) => a + b, 0))}.`,
  );

  lines.push('', 'Events the server made, by type:', '');
  lines.push(
    `| Type | ${studies.join(' | ')} |`,
    `| --- |${studies.map(() => ' ---: |').join('')}`,
  );
  const types = [
    ...new Set(studies.flatMap((s) => Object.keys(checks[s]?.serverTypes ?? {}))),
  ].sort();
  for (const type of types) {
    lines.push(
      `| \`${type}\` | ${studies.map((s) => int(checks[s]?.serverTypes[type] ?? 0)).join(' | ')} |`,
    );
  }

  lines.push('', '### Counts', '', '| | |', '| --- | ---: |');
  for (const [name, n] of Object.entries(metrics.counters())) lines.push(`| ${name} | ${int(n)} |`);

  lines.push('', '### Machine', '');
  if (results.containers.length > 0) {
    lines.push(
      'From `docker stats` every 10 s. CPU: 100 % is one core.',
      '',
      '| Container | Samples | CPU average % | CPU max % | Memory average MiB | Memory max MiB |',
      '| --- | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const c of results.containers) {
      lines.push(
        `| ${c.name} | ${String(c.samples)} | ${c.cpuAvg.toFixed(1)} | ${c.cpuMax.toFixed(1)} | ${int(c.memAvgMiB)} | ${int(c.memMaxMiB)} |`,
      );
    }
  } else {
    lines.push(
      results.dockerProblem
        ? `No container figures: ${results.dockerProblem}`
        : 'No container figures (run with `--docker <name>` to sample `docker stats`).',
    );
  }
  const g = results.generator;
  lines.push(
    '',
    `The load generator used ${g.cpuAvg.toFixed(0)} % CPU on average and ${int(g.rssMiB)} MiB; its timers ran up to ${ms(g.lagP99Ms)} ms late (99th percentile), ${ms(g.lagMaxMs)} ms at most.`,
  );
  return lines.join('\n');
}
