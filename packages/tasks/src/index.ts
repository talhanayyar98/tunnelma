import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { Slug, Task, TaskDifficulty } from '@tunnelma/shared';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

/** A task with its reference solution. The solution stays on the server. */
export interface TaskSource extends Task {
  solution: string;
}

/** The fields of `task.yaml`. */
const TaskFile = z.strictObject({
  id: Slug,
  title: z.string().min(1).max(120),
  language: z.literal('python'),
  difficulty: TaskDifficulty,
  tags: z.array(Slug).max(10),
});

const FILES = ['task.yaml', 'prompt.md', 'starter.py', 'tests.py', 'solution.py'] as const;

/**
 * Reads every task folder in `dir`, checks it and computes its version.
 * Throws with the folder name if anything is missing or invalid.
 * Without `dir`, reads `packages/tasks/tasks` (only when running from source, not from a bundle).
 */
export function loadTasks(dir?: string): TaskSource[] {
  dir ??= path.resolve(import.meta.dirname, '../tasks');
  const folders = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return folders.map((folder) => loadTask(path.join(dir, folder), folder));
}

function loadTask(dir: string, folder: string): TaskSource {
  const read = (file: string): string => {
    const full = path.join(dir, file);
    if (!existsSync(full)) throw new Error(`Task ${folder}: ${file} is missing.`);
    return readFileSync(full, 'utf8');
  };
  const [yamlText, prompt, starterCode, tests, solution] = FILES.map(read) as [
    string,
    string,
    string,
    string,
    string,
  ];
  const meta = TaskFile.safeParse(parseYaml(yamlText));
  if (!meta.success) throw new Error(`Task ${folder}: task.yaml: ${z.prettifyError(meta.error)}`);
  if (meta.data.id !== folder) {
    throw new Error(`Task ${folder}: the id in task.yaml (${meta.data.id}) must match the folder.`);
  }
  const content = { ...meta.data, prompt, starterCode, tests };
  const task = Task.safeParse({ ...content, version: versionOf(content) });
  if (!task.success) throw new Error(`Task ${folder}: ${z.prettifyError(task.error)}`);
  return { ...task.data, solution };
}

/** First 12 hex characters of the SHA-256 of everything a student sees or is tested on. */
export function versionOf(content: Omit<Task, 'version'>): string {
  const canonical = JSON.stringify([
    content.id,
    content.title,
    content.language,
    content.difficulty,
    content.tags,
    content.prompt,
    content.starterCode,
    content.tests,
  ]);
  return createHash('sha256').update(canonical).digest('hex').slice(0, 12);
}

/** The task as the browser receives it: without the solution. */
export function toPublicTask(source: TaskSource): Task {
  const { solution: _solution, ...task } = source;
  return task;
}
