/**
 * Records the edits of a group's shared code as `code.edit` events (decision 2 of the Phase 3
 * plan). Every change reaches the server on a logged-in connection, so its author is known. The
 * changes are kept in the order the server applied them:
 *
 * - consecutive changes by one member to one task within a second form one event, as in solo
 *   work, so keystroke timing is not kept;
 * - a change by another member, or to another task, closes the current event first.
 *
 * `docVersion` goes up by one with every change, per task, so applying a group's `code.edit`
 * events in `docVersion` order rebuilds the shared code exactly.
 */
import type { CodeChange } from '@tunnelma/shared';
import { CODE_LIMIT } from '@tunnelma/shared';
import type * as Y from 'yjs';
import type { z } from 'zod';

export type Change = z.infer<typeof CodeChange>;

/** How long one event collects a member's changes. */
export const EDIT_WINDOW_MS = 1_000;

/** Most changes in one event (the schema's limit). */
const MAX_CHANGES = 1_000;

/** One op of a Y.Text delta. */
export interface DeltaOp {
  insert?: unknown;
  delete?: number;
  retain?: number;
}

/**
 * A Y.Text delta as changes that apply one after another. Inserts longer than the event schema
 * allows are split into pieces at consecutive offsets.
 */
export function deltaToChanges(delta: readonly DeltaOp[]): Change[] {
  const changes: Change[] = [];
  let index = 0;
  for (const op of delta) {
    if (op.retain !== undefined) {
      index += op.retain;
    } else if (op.delete !== undefined) {
      changes.push({ offset: index, deleted: op.delete, inserted: '' });
    } else if (typeof op.insert === 'string') {
      for (let start = 0; start < op.insert.length; start += CODE_LIMIT) {
        const piece = op.insert.slice(start, start + CODE_LIMIT);
        changes.push({ offset: index, deleted: 0, inserted: piece });
        index += piece.length;
      }
    }
  }
  return changes;
}

/** Applies changes in order: how an analysis rebuilds the shared code from `code.edit` events. */
export function applyChanges(code: string, changes: readonly Change[]): string {
  let result = code;
  for (const c of changes) {
    result = result.slice(0, c.offset) + c.inserted + result.slice(c.offset + c.deleted);
  }
  return result;
}

/** One `code.edit` to store. */
export interface RecordedEdit {
  authorId: string;
  taskId: string;
  /** Version of the shared code after these changes. */
  docVersion: number;
  changes: Change[];
  /** Characters inserted and deleted, for the turn-taking script. */
  inserted: number;
  deleted: number;
}

interface Pending {
  authorId: string;
  taskId: string;
  startedAt: number;
  changes: Change[];
}

export class EditRecorder {
  readonly #versions: Map<string, number>;
  readonly #onFlush: (edit: RecordedEdit) => void;
  #pending: Pending | null = null;

  /** `versions`: the current version per task, kept up to date by the recorder. */
  constructor(versions: Map<string, number>, onFlush: (edit: RecordedEdit) => void) {
    this.#versions = versions;
    this.#onFlush = onFlush;
  }

  version(taskId: string): number {
    return this.#versions.get(taskId) ?? 0;
  }

  get versions(): ReadonlyMap<string, number> {
    return this.#versions;
  }

  /** The changes of one transaction by one member. */
  record(authorId: string, taskId: string, changes: readonly Change[], now: number): void {
    if (changes.length === 0) return;
    const pending = this.#pending;
    if (
      pending &&
      (pending.authorId !== authorId ||
        pending.taskId !== taskId ||
        now - pending.startedAt >= EDIT_WINDOW_MS)
    ) {
      this.flush();
    }
    this.#versions.set(taskId, this.version(taskId) + 1);
    this.#pending ??= { authorId, taskId, startedAt: now, changes: [] };
    this.#pending.changes.push(...changes);
  }

  /** Closes the current event if its second is over. Call regularly. */
  tick(now: number): void {
    if (this.#pending && now - this.#pending.startedAt >= EDIT_WINDOW_MS) this.flush();
  }

  /** Closes the current event now, such as before a run or when a member leaves. */
  flush(): void {
    const pending = this.#pending;
    if (!pending) return;
    this.#pending = null;
    const docVersion = this.version(pending.taskId);
    for (let i = 0; i < pending.changes.length; i += MAX_CHANGES) {
      const changes = pending.changes.slice(i, i + MAX_CHANGES);
      this.#onFlush({
        authorId: pending.authorId,
        taskId: pending.taskId,
        docVersion,
        changes,
        inserted: changes.reduce((n, c) => n + c.inserted.length, 0),
        deleted: changes.reduce((n, c) => n + c.deleted, 0),
      });
    }
  }
}

/**
 * Records the changes to one task's text. `authorOf` names the participant behind a transaction
 * origin, or null for the server's own changes (the starter code, loading a saved document).
 */
export function observeTask(
  text: Y.Text,
  taskId: string,
  recorder: EditRecorder,
  authorOf: (origin: unknown) => string | null,
  now: () => number,
): () => void {
  const handler = (event: Y.YTextEvent, transaction: Y.Transaction): void => {
    const author = authorOf(transaction.origin);
    if (author === null) return;
    recorder.record(author, taskId, deltaToChanges(event.delta as DeltaOp[]), now());
  };
  text.observe(handler);
  return () => {
    text.unobserve(handler);
  };
}
