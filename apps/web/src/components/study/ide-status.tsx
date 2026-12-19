'use client';

import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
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

/**
 * The bar along the bottom of the editor: whether Python is ready, where the cursor is, and
 * whether Tab moves the focus out of the editor rather than indenting.
 */
export function IdeStatus({
  runner,
  running,
  cursor,
  tabMovesFocus,
}: {
  runner: StudyState['runner'];
  running: boolean;
  cursor: CursorStore;
  tabMovesFocus: boolean;
}): ReactNode {
  const t = useT();
  const { line, column } = useSyncExternalStore(cursor.subscribe, cursor.get, cursor.get);
  return (
    <div className="ide-status" data-state={runner}>
      <span>
        {runner === 'loading' ? (
          <>
            <Spinner /> {t.ide.startingPython}
          </>
        ) : runner === 'failed' ? (
          <>
            <Icon name="alert" size={13} /> {t.ide.pythonFailed}
          </>
        ) : running ? (
          <>
            <Spinner /> {t.ide.running}
          </>
        ) : (
          <>
            <Icon name="check" size={13} /> {t.ide.pythonReady}
          </>
        )}
      </span>
      <div className="end">
        {tabMovesFocus && <span data-testid="tab-moves-focus">{t.ide.tabMovesFocus}</span>}
        <span>{t.ide.position(line, column)}</span>
        <span className="optional">{t.ide.spaces}</span>
        <span className="optional">UTF-8</span>
        <span>Python</span>
      </div>
    </div>
  );
}
