/**
 * Code edits as events: the changes of about one second of typing are grouped into one
 * `code.edit`, so individual keystroke timing (a behavioural biometric) is never recorded.
 */
import type { CodeChange } from '@tunnelma/shared';
import { IDLE_THRESHOLD_MS } from '@tunnelma/shared';
import type { z } from 'zod';

type Change = z.infer<typeof CodeChange>;

/** A change as Monaco reports it: offsets refer to the code before the whole edit. */
export interface EditorChange {
  rangeOffset: number;
  rangeLength: number;
  text: string;
}

/**
 * Monaco's changes of one edit (several with multiple cursors) all refer to the code before the
 * edit. Applied from the highest offset down, none moves the next one, so in that order they can
 * be applied one by one, as `code.edit` promises.
 */
export function toCodeChanges(changes: readonly EditorChange[]): Change[] {
  return [...changes]
    .sort((a, b) => b.rangeOffset - a.rangeOffset)
    .map((c) => ({ offset: c.rangeOffset, deleted: c.rangeLength, inserted: c.text }));
}

/** Applies changes in order: how an analysis rebuilds the code from `code.edit` events. */
export function applyChanges(code: string, changes: readonly Change[]): string {
  let result = code;
  for (const c of changes) {
    result = result.slice(0, c.offset) + c.inserted + result.slice(c.offset + c.deleted);
  }
  return result;
}

const MAX_CHANGES_PER_EVENT = 1_000;

/** Collects changes until the next `code.edit` is written; counts the code's version. */
export class EditBuffer {
  #changes: Change[] = [];
  #version: number;

  constructor(version = 0) {
    this.#version = version;
  }

  /** Goes up by one with every edit. */
  get version(): number {
    return this.#version;
  }

  get pending(): boolean {
    return this.#changes.length > 0;
  }

  add(changes: readonly Change[]): void {
    if (!changes.length) return;
    this.#changes.push(...changes);
    this.#version++;
  }

  /** The changes to write as code.edit events (more than one if there are very many). */
  take(): { docVersion: number; changes: Change[] }[] {
    const all = this.#changes;
    this.#changes = [];
    const groups: { docVersion: number; changes: Change[] }[] = [];
    for (let i = 0; i < all.length; i += MAX_CHANGES_PER_EVENT) {
      groups.push({ docVersion: this.#version, changes: all.slice(i, i + MAX_CHANGES_PER_EVENT) });
    }
    return groups;
  }
}

/** Idle: no edit for 30 s. Reports when an idle period starts and how long it lasted when it ends. */
export class IdleTracker {
  readonly #thresholdMs: number;
  #lastEditAt: number;
  #idle = false;

  constructor(now: number, thresholdMs = IDLE_THRESHOLD_MS) {
    this.#lastEditAt = now;
    this.#thresholdMs = thresholdMs;
  }

  get idle(): boolean {
    return this.#idle;
  }

  /** True if an idle period starts now. Call regularly. */
  check(now: number): boolean {
    if (this.#idle || now - this.#lastEditAt < this.#thresholdMs) return false;
    this.#idle = true;
    return true;
  }

  /**
   * Ends the current idle period, if any, and returns its length; null if there was none.
   * Called on an edit and when the student leaves the task.
   */
  end(now: number): number | null {
    const idleMs = this.#idle ? now - this.#lastEditAt : null;
    this.#idle = false;
    this.#lastEditAt = now;
    return idleMs;
  }
}
