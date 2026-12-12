import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { TaskContent } from '@tunnelma/shared';

import { parseTaskYaml, TaskFileError } from './yaml';

export * from './yaml';

/** A task's content with its version and reference solution. The solution stays on the server. */
export interface TaskSource extends TaskContent {
  version: string;
  solution: string;
}

const SUFFIX = '.task.yaml';

/**
 * Reads every `<id>.task.yaml` in `dir`, checks it and computes its version.
 * Throws with the file name if anything is missing or invalid.
 * Without `dir`, reads `packages/tasks/tasks` (only when running from source, not from a bundle).
 */
export function loadTasks(dir?: string): TaskSource[] {
  dir ??= path.resolve(import.meta.dirname, '../tasks');
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(SUFFIX))
    .sort();
  return files.map((file) => {
    let parsed;
    try {
      parsed = parseTaskYaml(readFileSync(path.join(dir, file), 'utf8'));
    } catch (error) {
      if (error instanceof TaskFileError) {
        throw new Error(`Task ${file}: ${error.message}`, { cause: error });
      }
      throw error;
    }
    if (parsed.kind !== 'task') throw new Error(`Task ${file}: this is a task set, not a task.`);
    const { format: _format, solution, ...content } = parsed.task;
    if (`${content.id}${SUFFIX}` !== file) {
      throw new Error(`Task ${file}: the id (${content.id}) must match the file name.`);
    }
    return { ...content, version: versionOf(content), solution };
  });
}

/**
 * First 12 hex characters of the SHA-256 of everything a task version covers. A task without
 * example tests and hints hashes exactly as in Phase 1, so versions recorded then still match.
 */
export function versionOf(content: TaskContent): string {
  const fields: unknown[] = [
    content.id,
    content.title,
    content.language,
    content.difficulty,
    content.tags,
    content.prompt,
    content.starterCode,
    content.tests,
  ];
  if (content.exampleTests !== '' || content.hints.length > 0) {
    fields.push(content.exampleTests, content.hints);
  }
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 12);
}
