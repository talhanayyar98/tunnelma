import type { TaskSetInput, TaskSetListItem } from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';
import type { z } from 'zod';

import type { Collections, TaskSetDoc } from '../db';
import { isDuplicateKey } from '../db';
import { HttpError } from '../http';
import { byRef, taskSetSlug } from './slugs';

type Input = z.output<typeof TaskSetInput>;

export function toTaskSet(doc: TaskSetDoc, studies: number): TaskSetListItem {
  return {
    id: doc._id,
    slug: doc.slug,
    title: doc.title,
    description: doc.description,
    taskIds: doc.taskIds,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    archivedAt: doc.archivedAt?.toISOString() ?? null,
    studies,
  };
}

export async function findTaskSet(c: Collections, id: string): Promise<TaskSetDoc> {
  const doc = await c.taskSets.findOne({ _id: id });
  if (!doc) throw new HttpError(404, 'not_found', 'No such task set.');
  return doc;
}

/** A task set named in a page's link: by its slug, or by its id (older links). */
export async function findTaskSetByRef(c: Collections, ref: string): Promise<TaskSetDoc> {
  const doc = await c.taskSets.findOne(byRef(ref));
  if (!doc) throw new HttpError(404, 'not_found', 'No such task set.');
  return doc;
}

/** Number of studies whose schedule uses each task set. */
export async function taskSetStudies(c: Collections, ids?: string[]): Promise<Map<string, number>> {
  const rows = await c.studies
    .aggregate<{ _id: string; n: number }>([
      { $unwind: '$schedule' },
      ...(ids ? [{ $match: { 'schedule.taskSetId': { $in: ids } } }] : []),
      { $group: { _id: { set: '$schedule.taskSetId', study: '$_id' } } },
      { $group: { _id: '$_id.set', n: { $sum: 1 } } },
    ])
    .toArray();
  return new Map(rows.map((r) => [r._id, r.n]));
}

/** Tasks must exist and be active, unless the set already had them. */
async function checkTasks(c: Collections, taskIds: string[], had: string[] = []): Promise<void> {
  const heads = await c.tasks.find({ _id: { $in: taskIds } }).toArray();
  const usable = new Set(
    heads.filter((h) => h.status === 'active' || had.includes(h._id)).map((h) => h._id),
  );
  const unknown = taskIds.filter((id) => !usable.has(id));
  if (unknown.length > 0) {
    throw new HttpError(400, 'unknown_task', `Unknown or archived task: ${unknown.join(', ')}.`);
  }
}

export async function createTaskSet(
  c: Collections,
  input: Input,
  options: { by: string | null; now: Date; checked?: boolean },
): Promise<TaskSetDoc> {
  const taskIds = input.taskIds;
  if (!options.checked) await checkTasks(c, taskIds);
  const doc: Omit<TaskSetDoc, 'slug'> = {
    _id: newId(options.now.getTime()),
    title: input.title,
    description: input.description,
    taskIds,
    createdBy: options.by,
    createdAt: options.now,
    updatedAt: options.now,
    archivedAt: null,
  };
  // A slug taken at the same moment by another new set: pick again.
  for (let attempt = 1; ; attempt += 1) {
    const saved: TaskSetDoc = { ...doc, slug: await taskSetSlug(c, input.title) };
    try {
      await c.taskSets.insertOne(saved);
      return saved;
    } catch (error) {
      if (!isDuplicateKey(error) || attempt === 3) throw error;
    }
  }
}

export async function updateTaskSet(
  c: Collections,
  id: string,
  input: Input,
  now: Date,
): Promise<TaskSetDoc> {
  const current = await findTaskSet(c, id);
  await checkTasks(c, input.taskIds, current.taskIds);
  const updated = await c.taskSets.findOneAndUpdate(
    { _id: id },
    {
      $set: {
        title: input.title,
        description: input.description,
        taskIds: input.taskIds,
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(404, 'not_found', 'No such task set.');
  return updated;
}

export async function setTaskSetArchived(
  c: Collections,
  id: string,
  archived: boolean,
  now: Date,
): Promise<TaskSetDoc> {
  const updated = await c.taskSets.findOneAndUpdate(
    { _id: id },
    { $set: { archivedAt: archived ? now : null, updatedAt: now } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(404, 'not_found', 'No such task set.');
  return updated;
}
