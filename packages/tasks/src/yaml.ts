/**
 * Task and task-set YAML files. The bundled tasks, the editor's import and its export all use this
 * format, so a task moves between them unchanged.
 */
import type { TaskFile, TaskSetFile } from '@tunnelma/shared';
import {
  TASK_FILE_FORMAT,
  TASK_SET_FILE_FORMAT,
  TaskFile as TaskFileSchema,
  TaskSetFile as TaskSetFileSchema,
} from '@tunnelma/shared';
import { Document, isScalar, isSeq, parse, visit } from 'yaml';
import { z } from 'zod';

export type ParsedFile = { kind: 'task'; task: TaskFile } | { kind: 'taskSet'; set: TaskSetFile };

/** A YAML file that is not a valid task or task set. The message says what is wrong. */
export class TaskFileError extends Error {}

/** Reads a task file or a task-set file; the `format` key tells them apart. */
export function parseTaskYaml(text: string): ParsedFile {
  let data: unknown;
  try {
    data = parse(text, { maxAliasCount: 0 });
  } catch (error) {
    throw new TaskFileError(`Not valid YAML: ${error instanceof Error ? error.message : ''}`, {
      cause: error,
    });
  }
  const format =
    typeof data === 'object' && data !== null ? (data as { format?: unknown }).format : undefined;
  if (format === TASK_FILE_FORMAT) {
    const parsed = TaskFileSchema.safeParse(data);
    if (!parsed.success) throw new TaskFileError(z.prettifyError(parsed.error));
    return { kind: 'task', task: parsed.data };
  }
  if (format === TASK_SET_FILE_FORMAT) {
    const parsed = TaskSetFileSchema.safeParse(data);
    if (!parsed.success) throw new TaskFileError(z.prettifyError(parsed.error));
    return { kind: 'taskSet', set: parsed.data };
  }
  throw new TaskFileError(
    `The file needs "format: ${TASK_FILE_FORMAT}" or "format: ${TASK_SET_FILE_FORMAT}".`,
  );
}

function render(value: object): string {
  const doc = new Document(value);
  // Tags read best on one line: tags: [loops, functions].
  visit(doc, {
    Pair(_key, pair) {
      if (isScalar(pair.key) && pair.key.value === 'tags' && isSeq(pair.value)) {
        pair.value.flow = true;
      }
    },
  });
  return doc.toString({
    lineWidth: 0,
    blockQuote: 'literal',
    flowCollectionPadding: false,
    singleQuote: true,
  });
}

/** The fields of a task file in a fixed order, so exports read the same every time. */
function ordered(task: Omit<TaskFile, 'format'>): Omit<TaskFile, 'format'> {
  return {
    id: task.id,
    title: task.title,
    language: task.language,
    difficulty: task.difficulty,
    tags: task.tags,
    prompt: task.prompt,
    starterCode: task.starterCode,
    exampleTests: task.exampleTests,
    tests: task.tests,
    hints: task.hints,
    solution: task.solution,
  };
}

export function taskToYaml(task: Omit<TaskFile, 'format'>): string {
  return render({ format: TASK_FILE_FORMAT, ...ordered(task) });
}

export function taskSetToYaml(set: Omit<TaskSetFile, 'format'>): string {
  return render({
    format: TASK_SET_FILE_FORMAT,
    title: set.title,
    description: set.description,
    tasks: set.tasks.map(ordered),
  });
}
