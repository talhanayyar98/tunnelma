import type { Writable } from 'node:stream';

import type { TaskVersionRow } from '@tunnelma/shared';
import {
  columnsOf,
  EVENT_TYPES,
  eventColumns,
  eventFileName,
  eventRow,
  EXPORT_TABLES,
  renderDataDictionary,
  rowOf,
  SCHEMA_VERSION,
} from '@tunnelma/shared';
import { taskToYaml } from '@tunnelma/tasks';

import type { AppContext } from '../context';
import type { ResearcherDoc, StudyDoc, TaskVersionDoc } from '../db';
import { toCondition, toConsent, toEvent, toParticipant, toSession, toStudy } from '../db/mappers';
import { latestVersions, versionsByKey } from '../services/tasks';
import { csvLine } from './csv';
import { ZipStream } from './zip';

/** File name for a study export, such as `tunnelma-intro-python-2026-12-11.zip`. */
export function exportFileName(study: StudyDoc, now: Date): string {
  const slug = study.title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `tunnelma-${slug || 'study'}-${now.toISOString().slice(0, 10)}.zip`;
}

/**
 * Streams a study's full export as a zip into `out`. Events are read with cursors, so a large
 * study is never held in memory. Contents and columns follow the data dictionary.
 */
export async function writeStudyExport(
  ctx: AppContext,
  study: StudyDoc,
  researcher: ResearcherDoc,
  out: Writable,
): Promise<void> {
  const now = ctx.now();
  const studyId = study._id;
  const [conditions, participants, consents, sessions] = await Promise.all([
    ctx.c.conditions.find({ studyId }).sort({ createdAt: 1 }).toArray(),
    ctx.c.participants.find({ studyId }).sort({ createdAt: 1 }).toArray(),
    ctx.c.consents.find({ studyId }).sort({ givenAt: 1 }).toArray(),
    ctx.c.sessions.find({ studyId }).sort({ startedAt: 1 }).toArray(),
  ]);
  const taskVersions = await taskVersionsOf(ctx, study, sessions);
  const zip = new ZipStream(out);

  const readme = [
    'Tunnelma study export',
    '',
    `Study: ${study.title} (${studyId})`,
    `Mode: ${study.mode}`,
    `Exported at: ${now.toISOString()}`,
    `Exported by: ${researcher.name}`,
    `Event schema version: ${SCHEMA_VERSION}`,
    `Participants: ${String(participants.length)}, sessions: ${String(sessions.length)}`,
    '',
    'DATA_DICTIONARY.md describes every file and column.',
    'Participants appear only under pseudonymous ids and codes.',
    '',
  ].join('\n');
  await zip.addFile('README.txt', [readme]);
  await zip.addFile('DATA_DICTIONARY.md', [renderDataDictionary()]);
  await zip.addFile('study.json', [`${JSON.stringify(toStudy(study), null, 2)}\n`]);

  const tables: Record<string, unknown[]> = {
    'participants.csv': participants.map(toParticipant),
    'sessions.csv': sessions.map(toSession),
    'conditions.csv': conditions.map(toCondition),
    'consents.csv': consents.map(toConsent),
    'task_versions.csv': taskVersions.map(taskVersionRow),
  };
  for (const table of EXPORT_TABLES) {
    const columns = columnsOf(table.schema);
    const rows = tables[table.file] ?? [];
    await zip.addFile(table.file, [
      csvLine(columns.map((c) => c.name)),
      ...rows.map((row) => csvLine(rowOf(row, columns))),
    ]);
  }

  for (const doc of taskVersions) {
    await zip.addFile(`tasks/${doc.taskId}@${doc.version}.yaml`, [taskYaml(doc)]);
  }

  await zip.addFile('events.jsonl', jsonLines(ctx, studyId));
  for (const type of EVENT_TYPES) {
    const header = csvLine(eventColumns(type).map((c) => c.name));
    await zip.addFile(eventFileName(type), csvRows(ctx, studyId, type, header));
  }
  await zip.finish();
}

/** Every task version a session used, plus the current version of each of the study's tasks. */
async function taskVersionsOf(
  ctx: AppContext,
  study: StudyDoc,
  sessions: { tasks: { id: string; version: string }[] }[],
): Promise<TaskVersionDoc[]> {
  const latest = await latestVersions(ctx.c, study.taskIds);
  const refs = [...sessions.flatMap((s) => s.tasks), ...latest.values()].map((t) => ({
    id: 'taskId' in t ? t.taskId : t.id,
    version: t.version,
  }));
  const docs = await versionsByKey(ctx.c, refs);
  return [...docs.values()].sort(
    (a, b) => a.taskId.localeCompare(b.taskId) || a.revision - b.revision,
  );
}

function taskVersionRow(doc: TaskVersionDoc): TaskVersionRow {
  return {
    id: doc.taskId,
    version: doc.version,
    revision: doc.revision,
    title: doc.title,
    language: doc.language,
    difficulty: doc.difficulty,
    tags: doc.tags,
    hints: doc.hints.length,
    createdAt: doc.createdAt.toISOString(),
  };
}

/** The exact task a session saw, as a task file, without the reference solution. */
function taskYaml(doc: TaskVersionDoc): string {
  const { _id, taskId, version: _v, revision: _r, createdBy: _b, createdAt: _a, ...content } = doc;
  return taskToYaml({ id: taskId, ...content, solution: '' });
}

async function* jsonLines(ctx: AppContext, studyId: string): AsyncIterable<string> {
  const cursor = ctx.c.events.find({ studyId }).sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) yield `${JSON.stringify(toEvent(doc))}\n`;
}

async function* csvRows(
  ctx: AppContext,
  studyId: string,
  type: (typeof EVENT_TYPES)[number],
  header: string,
): AsyncIterable<string> {
  yield header;
  const cursor = ctx.c.events.find({ studyId, type }).sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) yield csvLine(eventRow(toEvent(doc)));
}
