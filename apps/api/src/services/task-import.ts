/** Importing tasks and task sets from YAML, and exporting them. */
import type { TaskImportOutcome, TaskImportResponse, TaskInput } from '@tunnelma/shared';
import type { TaskFile } from '@tunnelma/shared';
import {
  parseTaskYaml,
  TaskFileError,
  taskSetToYaml,
  taskToYaml,
  versionOf,
} from '@tunnelma/tasks';

import type { Collections, ResearcherDoc, TaskDoc, TaskVersionDoc } from '../db';
import { HttpError } from '../http';
import { audit } from './audit';
import { createTaskSet } from './task-sets';
import { checkTests, contentOf, findTask, latestVersionOf, saveTask, versionKey } from './tasks';

type FileTask = Omit<TaskFile, 'format'>;

/**
 * Imports a task file or a task-set file. Every task is checked before anything is saved. A task
 * whose id exists becomes a new version of it (or stays as it is if nothing changed); an empty
 * solution in the file keeps the stored one. A task set is created with the imported tasks.
 */
export async function importYaml(
  c: Collections,
  yaml: string,
  options: { by: ResearcherDoc; now: Date; dryRun: boolean },
): Promise<TaskImportResponse> {
  let parsed;
  try {
    parsed = parseTaskYaml(yaml);
  } catch (error) {
    if (error instanceof TaskFileError) throw new HttpError(400, 'invalid_file', error.message);
    throw error;
  }
  const tasks: FileTask[] =
    parsed.kind === 'task' ? [(({ format: _f, ...task }) => task)(parsed.task)] : parsed.set.tasks;
  const ids = tasks.map((t) => t.id);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length > 0) {
    throw new HttpError(
      400,
      'invalid_file',
      `Tasks listed twice: ${[...new Set(twice)].join(', ')}.`,
    );
  }
  for (const task of tasks) {
    try {
      checkTests(task);
    } catch (error) {
      if (error instanceof HttpError) {
        throw new HttpError(error.status, error.code, `${task.id}: ${error.message}`);
      }
      throw error;
    }
  }

  const heads = new Map(
    (await c.tasks.find({ _id: { $in: ids } }).toArray()).map((h) => [h._id, h]),
  );
  const result: TaskImportResponse = { tasks: [], taskSet: null };
  for (const task of tasks) {
    const head = heads.get(task.id);
    const version = versionOf(contentOf(task));
    const outcome: TaskImportOutcome = !head
      ? 'new_task'
      : head.latestVersion === version
        ? 'unchanged'
        : 'new_version';
    if (options.dryRun) {
      result.tasks.push({ id: task.id, title: task.title, outcome, revision: null });
      continue;
    }
    const input: TaskInput = { ...task, solution: task.solution || (head?.solution ?? '') };
    const saved = await saveTask(c, input, {
      by: options.by._id,
      now: options.now,
      mode: 'upsert',
      source: 'import',
    });
    result.tasks.push({
      id: task.id,
      title: task.title,
      outcome,
      revision: saved.version.revision,
    });
    if (outcome !== 'unchanged') {
      await audit(c, {
        actor: options.by,
        action: 'task.import',
        target: { kind: 'task', id: task.id, label: task.title },
        details: outcome === 'new_task' ? 'new task' : `revision ${String(saved.version.revision)}`,
        at: options.now,
      });
    }
  }

  if (parsed.kind === 'taskSet') {
    const { title, description } = parsed.set;
    if (options.dryRun) {
      result.taskSet = { id: null, slug: null, title };
    } else {
      const set = await createTaskSet(
        c,
        { title, description, taskIds: ids },
        { by: options.by._id, now: options.now, checked: true },
      );
      await audit(c, {
        actor: options.by,
        action: 'task_set.import',
        target: { kind: 'task_set', id: set._id, label: title },
        details: `${String(ids.length)} tasks`,
        at: options.now,
      });
      result.taskSet = { id: set._id, slug: set.slug, title };
    }
  }
  return result;
}

function fileTask(head: TaskDoc, doc: TaskVersionDoc): FileTask {
  const { _id, taskId, version: _v, revision: _r, createdBy: _b, createdAt: _a, ...content } = doc;
  return { id: taskId, ...content, solution: head.solution };
}

/** A task as a YAML file, with its reference solution: for researchers sharing tasks. */
export async function taskYaml(c: Collections, id: string, version?: string): Promise<string> {
  const head = await findTask(c, id);
  const doc = version
    ? await c.taskVersions.findOne({ _id: versionKey(id, version) })
    : await latestVersionOf(c, head);
  if (!doc) throw new HttpError(404, 'not_found', 'No such version of this task.');
  return taskToYaml(fileTask(head, doc));
}

/** A task set with the current version of each of its tasks, as one YAML file. */
export async function taskSetYaml(
  c: Collections,
  set: { title: string; description: string; taskIds: string[] },
): Promise<string> {
  const tasks: FileTask[] = [];
  for (const id of set.taskIds) {
    const head = await findTask(c, id);
    tasks.push(fileTask(head, await latestVersionOf(c, head)));
  }
  return taskSetToYaml({ title: set.title, description: set.description, tasks });
}
