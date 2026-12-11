import type { Task } from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';

/** The task as the browser receives it: without the hints and the reference solution. */
export function toPublicTask(task: TaskSource, revision = 1): Task {
  const { hints: _hints, solution: _solution, ...rest } = task;
  return { ...rest, revision };
}
