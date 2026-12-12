import { z } from 'zod';

import { Id, IsoDateTime, Slug } from './ids';
import { TaskId } from './tasks';

const taskIds = z
  .array(TaskId)
  .max(50)
  .refine((ids) => new Set(ids).size === ids.length, { error: 'A task can appear only once.' })
  .describe('Tasks of the set, in order.');

/** An ordered group of tasks. A study's sessions each use one. */
export const TaskSet = z.object({
  id: Id,
  slug: Slug.describe('Readable name for links, made from the title when the set was created.'),
  title: z.string().trim().min(1).max(200).describe('Task set title.'),
  description: z.string().max(2_000).describe('Notes for researchers.'),
  taskIds,
  createdBy: Id.nullable().describe('Researcher who made it; empty if made by a migration.'),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  archivedAt: IsoDateTime.nullable().describe('When it was archived; empty if in use.'),
});
export type TaskSet = z.infer<typeof TaskSet>;

/** Body of `POST /task-sets` and `PUT /task-sets/:id`. */
export const TaskSetInput = z.object({
  title: TaskSet.shape.title,
  description: z.string().max(2_000).default(''),
  taskIds,
});
export type TaskSetInput = z.input<typeof TaskSetInput>;

export const TaskSetListItem = TaskSet.extend({
  studies: z.number().int().min(0).describe('Studies whose schedule uses the set.'),
});
export type TaskSetListItem = z.infer<typeof TaskSetListItem>;

export const TaskSetListResponse = z.object({ taskSets: z.array(TaskSetListItem) });
export type TaskSetListResponse = z.infer<typeof TaskSetListResponse>;

export const TaskSetResponse = z.object({ taskSet: TaskSetListItem });
export type TaskSetResponse = z.infer<typeof TaskSetResponse>;
