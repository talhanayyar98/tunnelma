import type { Writable } from 'node:stream';

import type { HintRow, PromptVersion, TaskVersionRow } from '@tunnelma/shared';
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
import { promptMarkdown } from '../services/llm/prompts';
import { versionsByKey } from '../services/tasks';
import { csvLine } from './csv';
import type { ExportScope } from './rows';
import {
  groupMemberRows,
  groupRows,
  hintRows,
  questionnaireItemRows,
  questionnaireResponseRows,
  scheduleRows,
  sessionSummaryRows,
} from './rows';
import { ZipStream } from './zip';

/** File name for a study export, such as `tunnelma-intro-python-2026-12-11.zip`. */
export function exportFileName(study: Pick<StudyDoc, 'slug'>, now: Date): string {
  return `tunnelma-${study.slug}-${now.toISOString().slice(0, 10)}.zip`;
}

/**
 * Streams a study's full export as a zip into `out`. Events are read with cursors, so a large
 * study is never held in memory. Contents and columns follow the data dictionary. Participants
 * who withdrew keep their row and consent record; their sessions and events are left out.
 */
export async function writeStudyExport(
  ctx: AppContext,
  study: StudyDoc,
  researcher: ResearcherDoc,
  out: Writable,
): Promise<void> {
  const now = ctx.now();
  const studyId = study._id;
  const [conditions, participants, consents, questionnaires, groups] = await Promise.all([
    ctx.c.conditions.find({ studyId }).sort({ createdAt: 1 }).toArray(),
    ctx.c.participants.find({ studyId }).sort({ createdAt: 1 }).toArray(),
    ctx.c.consents.find({ studyId }).sort({ givenAt: 1 }).toArray(),
    ctx.c.questionnaires.find({ studyId }).sort({ order: 1 }).toArray(),
    ctx.c.groups.find({ studyId }).sort({ formedAt: 1 }).toArray(),
  ]);
  const withdrawn = participants.filter((p) => p.withdrawnAt !== null).map((p) => p._id);
  const scope: ExportScope = { studyId, participantId: { $nin: withdrawn } };
  const sessions = await ctx.c.sessions.find(scope).sort({ startedAt: 1 }).toArray();
  const [taskVersions, summary, hints, responses, members] = await Promise.all([
    taskVersionsOf(ctx, study, sessions),
    sessionSummaryRows(ctx, scope, sessions, participants, conditions, groups),
    hintRows(ctx, scope, sessions, participants, conditions, groups),
    questionnaireResponseRows(ctx, scope, sessions, questionnaires),
    groupMemberRows(ctx, scope, groups, participants, now),
  ]);
  const zip = new ZipStream(out);

  const readme = [
    'Tunnelma study export',
    '',
    `Study: ${study.title} (${studyId})`,
    `Mode: ${study.mode}`,
    `Exported at: ${now.toISOString()}`,
    `Exported by: ${researcher.name}`,
    `Event schema version: ${SCHEMA_VERSION}`,
    `Participants: ${String(participants.length)} (${String(withdrawn.length)} withdrew; their sessions and events are not included), sessions: ${String(sessions.length)}, groups: ${String(groups.length)}`,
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
    'session_summary.csv': summary,
    'conditions.csv': conditions.map(toCondition),
    'groups.csv': groupRows(groups, conditions),
    'group_members.csv': members,
    'hints.csv': hints,
    'consents.csv': consents.map(toConsent),
    'task_versions.csv': taskVersions.map(taskVersionRow),
    'schedule.csv': scheduleRows(study),
    'questionnaire_items.csv': questionnaireItemRows(questionnaires),
    'questionnaire_answers.csv': responses.answers,
    'questionnaire_scores.csv': responses.scores,
  };
  for (const table of EXPORT_TABLES) {
    const columns = columnsOf(table.schema);
    const rows = tables[table.file] ?? [];
    await zip.addFile(table.file, [
      csvLine(columns.map((c) => c.name)),
      ...rows.map((row) => csvLine(rowOf(row, columns))),
    ]);
  }

  for (const version of promptVersionsOf(study, hints)) {
    await zip.addFile(`prompts/${version}.md`, [promptMarkdown(version)]);
  }

  for (const doc of taskVersions) {
    await zip.addFile(`tasks/${doc.taskId}@${doc.version}.yaml`, [taskYaml(doc)]);
  }

  await zip.addFile('events.jsonl', jsonLines(ctx, scope));
  for (const type of EVENT_TYPES) {
    const header = csvLine(eventColumns(type).map((c) => c.name));
    await zip.addFile(eventFileName(type), csvRows(ctx, scope, type, header));
  }
  await zip.finish();
}

/** The prompt versions the study is set to and its hints used. */
function promptVersionsOf(study: StudyDoc, hints: readonly HintRow[]): PromptVersion[] {
  const versions = new Set<PromptVersion>();
  if (study.llm) versions.add(study.llm.promptVersion);
  for (const hint of hints) if (hint.promptVersion) versions.add(hint.promptVersion);
  return [...versions].sort();
}

/** Every task version a session used, plus the versions the study's schedule fixed. */
async function taskVersionsOf(
  ctx: AppContext,
  study: StudyDoc,
  sessions: { tasks: { id: string; version: string }[] }[],
): Promise<TaskVersionDoc[]> {
  const refs = [...sessions.flatMap((s) => s.tasks), ...study.schedule.flatMap((s) => s.tasks)];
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

async function* jsonLines(ctx: AppContext, scope: ExportScope): AsyncIterable<string> {
  const cursor = ctx.c.events.find(scope).sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) yield `${JSON.stringify(toEvent(doc))}\n`;
}

async function* csvRows(
  ctx: AppContext,
  scope: ExportScope,
  type: (typeof EVENT_TYPES)[number],
  header: string,
): AsyncIterable<string> {
  yield header;
  const cursor = ctx.c.events.find({ ...scope, type }).sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) yield csvLine(eventRow(toEvent(doc)));
}
