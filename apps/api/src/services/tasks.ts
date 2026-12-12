/**
 * Tasks in the database. A task has a head document (current version, status, reference solution)
 * and one immutable document per version. Sessions point at versions, so versions are never
 * changed or removed while anything uses them.
 */
import type { Task, TaskContent, TaskDetail, TaskInput, TaskVersionRecord } from '@tunnelma/shared';
import { testNames } from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';
import { versionOf } from '@tunnelma/tasks';

import type { Collections, TaskDoc, TaskVersionDoc } from '../db';
import { isDuplicateKey } from '../db';
import { HttpError } from '../http';

export const versionKey = (id: string, version: string): string => `${id}@${version}`;

/** The task as the browser receives it: without the hints and the reference solution. */
export function toPublicTask(doc: TaskVersionDoc): Task {
  const { _id, taskId, hints: _hints, createdBy: _by, createdAt: _at, ...rest } = doc;
  return { id: taskId, ...rest };
}

export function toVersionRecord(doc: TaskVersionDoc): TaskVersionRecord {
  const { _id, taskId, createdAt, ...rest } = doc;
  return { id: taskId, ...rest, createdAt: createdAt.toISOString() };
}

export function toTaskDetail(head: TaskDoc, latest: TaskVersionDoc): TaskDetail {
  return {
    ...toVersionRecord(latest),
    status: head.status,
    source: head.source,
    solution: head.solution,
    testedVersion: head.testedVersion,
    updatedAt: head.updatedAt.toISOString(),
  };
}

export function contentOf(input: TaskContent): TaskContent {
  const { id, title, language, difficulty, tags, prompt, starterCode, tests, exampleTests, hints } =
    input;
  return { id, title, language, difficulty, tags, prompt, starterCode, tests, exampleTests, hints };
}

/** Checks what the schema cannot: the tests define test functions, and no name is used twice. */
export function checkTests(content: Pick<TaskContent, 'tests' | 'exampleTests'>): void {
  const hidden = testNames(content.tests);
  if (hidden.length === 0) {
    throw new HttpError(400, 'no_tests', 'The hidden tests need at least one test_ function.');
  }
  const names = [...hidden, ...testNames(content.exampleTests)];
  const twice = names.filter((name, i) => names.indexOf(name) !== i);
  if (twice.length > 0) {
    throw new HttpError(400, 'duplicate_test', `Test names used twice: ${twice.join(', ')}.`);
  }
}

export async function findTask(c: Collections, id: string): Promise<TaskDoc> {
  const head = await c.tasks.findOne({ _id: id });
  if (!head) throw new HttpError(404, 'not_found', 'No such task.');
  return head;
}

export async function latestVersionOf(c: Collections, head: TaskDoc): Promise<TaskVersionDoc> {
  const doc = await c.taskVersions.findOne({ _id: versionKey(head._id, head.latestVersion) });
  if (!doc) throw new Error(`Task ${head._id} has no version ${head.latestVersion}.`);
  return doc;
}

export async function taskDetail(c: Collections, id: string): Promise<TaskDetail> {
  const head = await findTask(c, id);
  return toTaskDetail(head, await latestVersionOf(c, head));
}

/** The current version of each task, for the ids that exist. */
export async function latestVersions(
  c: Collections,
  ids: readonly string[],
): Promise<Map<string, TaskVersionDoc>> {
  const heads = await c.tasks.find({ _id: { $in: [...ids] } }).toArray();
  const docs = await c.taskVersions
    .find({ _id: { $in: heads.map((h) => versionKey(h._id, h.latestVersion)) } })
    .toArray();
  return new Map(docs.map((d) => [d.taskId, d]));
}

/** The given versions, keyed by `versionKey`. Missing ones are left out. */
export async function versionsByKey(
  c: Collections,
  refs: readonly { id: string; version: string }[],
): Promise<Map<string, TaskVersionDoc>> {
  const keys = [...new Set(refs.map((r) => versionKey(r.id, r.version)))];
  const docs = await c.taskVersions.find({ _id: { $in: keys } }).toArray();
  return new Map(docs.map((d) => [d._id, d]));
}

export interface SaveOptions {
  by: string | null;
  now: Date;
  /** `create` refuses an existing id; `update` needs one; `upsert` (imports) does either. */
  mode: 'create' | 'update' | 'upsert';
  source: TaskDoc['source'];
}

export interface SaveResult {
  head: TaskDoc;
  version: TaskVersionDoc;
  /** True if the content was new, so a version was saved. */
  newVersion: boolean;
  /** True if the task did not exist before. */
  newTask: boolean;
}

/**
 * Saves a task. Content that matches an existing version makes no new version (the task points
 * back at it); new content becomes the next revision. "Test this task" runs the starter code, the
 * tests and the reference solution, so the "tested" mark moves to the new version when none of
 * them changed (a new description or hint, say), and is cleared when the solution changed.
 */
export async function saveTask(
  c: Collections,
  input: TaskInput,
  options: SaveOptions,
): Promise<SaveResult> {
  const content = contentOf(input);
  checkTests(content);
  const version = versionOf(content);
  const { now, by } = options;
  let head = await c.tasks.findOne({ _id: content.id });
  if (head && options.mode === 'create') {
    throw new HttpError(409, 'task_exists', `A task with the id ${content.id} already exists.`);
  }
  if (!head && options.mode === 'update') {
    throw new HttpError(404, 'not_found', 'No such task.');
  }
  const newTask = head === null;

  let doc = await c.taskVersions.findOne({ _id: versionKey(content.id, version) });
  const newVersion = doc === null;
  if (!head) {
    head = {
      _id: content.id,
      latestVersion: version,
      revisions: 0,
      status: 'active',
      source: options.source,
      solution: input.solution,
      testedVersion: null,
      createdBy: by,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await c.tasks.insertOne(head);
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      throw new HttpError(409, 'task_exists', `A task with the id ${content.id} already exists.`);
    }
  }
  if (!doc) {
    // Taking the revision number atomically keeps two saves at once from sharing one.
    const counted = await c.tasks.findOneAndUpdate(
      { _id: content.id },
      { $inc: { revisions: 1 } },
      { returnDocument: 'after' },
    );
    const { id: taskId, ...fields } = content;
    doc = {
      _id: versionKey(taskId, version),
      taskId,
      version,
      revision: counted?.revisions ?? 1,
      ...fields,
      createdBy: by,
      createdAt: now,
    };
    try {
      await c.taskVersions.insertOne(doc);
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      doc = await c.taskVersions.findOne({ _id: versionKey(content.id, version) });
      if (!doc) throw error;
    }
  }
  const solutionChanged = input.solution !== head.solution;
  const tested =
    !solutionChanged && head.testedVersion !== null
      ? await c.taskVersions.findOne({ _id: versionKey(content.id, head.testedVersion) })
      : null;
  const stillTested =
    tested !== null &&
    tested.starterCode === content.starterCode &&
    tested.tests === content.tests &&
    tested.exampleTests === content.exampleTests;
  const updated = await c.tasks.findOneAndUpdate(
    { _id: content.id },
    {
      $set: {
        latestVersion: version,
        solution: input.solution,
        updatedAt: now,
        ...(solutionChanged && { testedVersion: null }),
        ...(stillTested && { testedVersion: version }),
      },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(404, 'not_found', 'No such task.');
  return { head: updated, version: doc, newVersion, newTask };
}

/** Where a task is used: by sessions, study schedules or task sets. Used tasks can't be deleted. */
export async function taskUsage(
  c: Collections,
  id: string,
): Promise<{ sessions: number; studies: number; taskSets: number }> {
  const [sessions, studies, taskSets] = await Promise.all([
    c.sessions.countDocuments({ 'tasks.id': id }),
    c.studies.countDocuments({ 'schedule.tasks.id': id }),
    c.taskSets.countDocuments({ taskIds: id }),
  ]);
  return { sessions, studies, taskSets };
}

/** For each version of a task: the studies whose sessions or (fixed) schedule use it. */
export async function versionStudies(
  c: Collections,
  id: string,
): Promise<Map<string, { id: string; slug: string; title: string }[]>> {
  const [fromSessions, scheduled] = await Promise.all([
    c.sessions
      .aggregate<{ _id: string; studies: string[] }>([
        { $match: { 'tasks.id': id } },
        { $unwind: '$tasks' },
        { $match: { 'tasks.id': id } },
        { $group: { _id: '$tasks.version', studies: { $addToSet: '$studyId' } } },
      ])
      .toArray(),
    c.studies
      .find<{
        _id: string;
        schedule: { tasks: { id: string; version: string }[] }[];
      }>({ 'schedule.tasks.id': id }, { projection: { schedule: 1 } })
      .toArray(),
  ]);
  const byVersion = new Map<string, Set<string>>();
  const add = (version: string, studyId: string): void => {
    const set = byVersion.get(version) ?? new Set<string>();
    set.add(studyId);
    byVersion.set(version, set);
  };
  for (const row of fromSessions) for (const studyId of row.studies) add(row._id, studyId);
  for (const study of scheduled) {
    for (const task of study.schedule.flatMap((s) => s.tasks)) {
      if (task.id === id) add(task.version, study._id);
    }
  }
  const ids = [...new Set([...byVersion.values()].flatMap((set) => [...set]))];
  const studies = new Map(
    (
      await c.studies.find({ _id: { $in: ids } }, { projection: { slug: 1, title: 1 } }).toArray()
    ).map((s) => [s._id, s]),
  );
  return new Map(
    [...byVersion].map(([version, set]) => [
      version,
      [...set]
        .map((studyId) => {
          const study = studies.get(studyId);
          return { id: studyId, slug: study?.slug ?? studyId, title: study?.title ?? studyId };
        })
        .sort((a, b) => a.title.localeCompare(b.title)),
    ]),
  );
}

export async function setTaskStatus(
  c: Collections,
  id: string,
  status: TaskDoc['status'],
  now: Date,
): Promise<TaskDoc> {
  const updated = await c.tasks.findOneAndUpdate(
    { _id: id },
    { $set: { status, updatedAt: now } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(404, 'not_found', 'No such task.');
  return updated;
}

/** Deletes a task and its versions, but only if nothing has used it; otherwise archive it. */
export async function deleteTask(c: Collections, id: string): Promise<void> {
  await findTask(c, id);
  const usage = await taskUsage(c, id);
  if (usage.sessions + usage.studies + usage.taskSets > 0) {
    throw new HttpError(
      409,
      'task_in_use',
      'This task is used by a study, a session or a task set. Archive it instead.',
    );
  }
  await c.taskVersions.deleteMany({ taskId: id });
  await c.tasks.deleteOne({ _id: id });
}

/** Records that the reference solution passed every test of the current version. */
export async function markTested(
  c: Collections,
  id: string,
  version: string,
  now: Date,
): Promise<TaskDoc> {
  const updated = await c.tasks.findOneAndUpdate(
    { _id: id, latestVersion: version },
    { $set: { testedVersion: version, updatedAt: now } },
    { returnDocument: 'after' },
  );
  if (!updated) {
    throw new HttpError(
      409,
      'version_changed',
      'The task changed since it was tested. Test again.',
    );
  }
  return updated;
}

/**
 * Puts the tasks shipped with Tunnelma into the database, once. A task already there is left
 * alone: researchers may have edited it. If Phase 1 sessions used an older version (before hints
 * were added), that version is stored first, so those sessions still find their exact task.
 */
export async function importBundledTasks(
  c: Collections,
  sources: readonly TaskSource[],
  now: Date,
): Promise<number> {
  let imported = 0;
  for (const source of sources) {
    if (await c.tasks.findOne({ _id: source.id })) continue;
    const { version: _version, solution, ...content } = source;
    const legacy = { ...content, hints: [], exampleTests: '' };
    const legacyVersion = versionOf(legacy);
    if (
      legacyVersion !== source.version &&
      (await c.sessions.countDocuments({ tasks: { id: source.id, version: legacyVersion } })) > 0
    ) {
      await saveTask(
        c,
        { ...legacy, solution },
        { by: null, now, mode: 'upsert', source: 'bundled' },
      );
    }
    await saveTask(
      c,
      { ...content, solution },
      { by: null, now, mode: 'upsert', source: 'bundled' },
    );
    imported += 1;
  }
  return imported;
}
