/**
 * Writes the training table of a study export: one row per answered check-in, with the course
 * features of the moment it appeared and the answer as the label (src/services/ml/dataset.ts).
 * services/ml trains on it. With --lab, for a lab model: the signal features of the minute before
 * are added, and check-ins without webcam and mouse windows in that minute are left out.
 *
 *   pnpm ml:dataset <export.zip> [--lab] [--out dataset.csv]
 *
 * Without --out the table goes to standard output. Paths are read from where pnpm was run.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { strFromU8, unzipSync } from 'fflate';

import { parseCsv } from '../src/export/csv';
import type { DatasetSession } from '../src/services/ml/dataset';
import { datasetCsv, datasetRows, readEvents } from '../src/services/ml/dataset';

const NEEDED = ['events.jsonl', 'sessions.csv'];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, lab: { type: 'boolean', default: false } },
});
const [zipPath] = positionals;
if (!zipPath || positionals.length > 1) {
  console.error('Usage: pnpm ml:dataset <export.zip> [--lab] [--out dataset.csv]');
  process.exit(1);
}
const from = process.env.INIT_CWD ?? process.cwd();

const files = unzipSync(readFileSync(path.resolve(from, zipPath)), {
  filter: (file) => NEEDED.includes(file.name),
});
const text = (name: string): string => {
  const file = files[name];
  if (!file) throw new Error(`${zipPath} has no ${name}: is it a Tunnelma study export?`);
  return strFromU8(file);
};

const sessions: DatasetSession[] = parseCsv(text('sessions.csv')).map((row) => ({
  id: row.id ?? '',
  participantId: row.participantId ?? '',
  conditionId: row.conditionId ?? '',
  // An empty cell means no group.
  groupId: row.groupId === undefined || row.groupId === '' ? null : row.groupId,
  startedAt: Date.parse(row.startedAt ?? ''),
}));
const options = { lab: values.lab };
const rows = datasetRows(sessions, readEvents(text('events.jsonl'), options), options);
const csv = datasetCsv(rows, options);
if (values.out) writeFileSync(path.resolve(from, values.out), csv);
else process.stdout.write(csv);

const participants = new Set(rows.map((r) => r.participantId)).size;
const struggling = rows.filter((r) => r.label === 'struggling').length;
console.error(
  `${String(rows.length)} rows from ${String(participants)} participants; ${String(struggling)} labelled struggling.`,
);
