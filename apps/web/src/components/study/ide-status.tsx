'use client';

import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { StudyState } from '../../lib/study/controller';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/spinner';

export interface Cursor {
  line: number;
  column: number;
}

/** The editor's cursor, kept outside React state so that only the status bar redraws as it moves. */
export class CursorStore {
  #value: Cursor = { line: 1, column: 1 };
  readonly #listeners = new Set<() => void>();

  get = (): Cursor => this.#value;

  set = (line: number, column: number): void => {
    this.#value = { line, column };
    for (const listener of this.#listeners) listener();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
}

/** The bar along the bottom of the editor: whether Python is ready, and where the cursor is. */
export function IdeStatus({
  runner,
  running,
  cursor,
}: {
  runner: StudyState['runner'];
  running: boolean;
  cursor: CursorStore;
}): ReactNode {
  const { line, column } = useSyncExternalStore(cursor.subscribe, cursor.get, cursor.get);
  return (
    <div className="ide-status" data-state={runner}>
      <span>
        {runner === 'loading' ? (
          <>
            <Spinner /> Starting Python… the first time takes a few seconds
          </>
        ) : runner === 'failed' ? (
          <>
            <Icon name="alert" size={13} /> Python could not start
          </>
        ) : running ? (
          <>
            <Spinner /> Running…
          </>
        ) : (
          <>
            <Icon name="check" size={13} /> Python ready
          </>
        )}
      </span>
      <div className="end">
        <span>
          Ln {line}, Col {column}
        </span>
        <span className="optional">Spaces: 4</span>
        <span className="optional">UTF-8</span>
        <span>Python</span>
      </div>
    </div>
  );
}
