'use client';

import type { TaskInput } from '@tunnelma/shared';
import { testsOf } from '@tunnelma/shared';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { errorMessage } from '../../../lib/api';
import { sharedRunner } from '../../../lib/runner/shared';
import type { RunResult } from '../../../lib/runner/types';
import { CursorStore, IdeStatus } from '../../study/ide-status';
import { RunOutput } from '../../study/run-output';
import { TaskBrief } from '../../study/task-brief';
import { Alert } from '../../ui/alert';
import { Icon, PythonFileIcon } from '../../ui/icons';
import { LogoMark } from '../../ui/logo';
import { Loading, Spinner } from '../../ui/spinner';

const CodeEditor = dynamic(() => import('../../editor/code-editor'), {
  ssr: false,
  loading: () => (
    <div className="code-editor loading">
      <Loading>Loading the editor…</Loading>
    </div>
  ),
});

const ignore = (): void => undefined;

/**
 * The task as a student sees it, over the whole window: the brief, the editor with the starter
 * code, and Run against all the tests. Nothing is saved or recorded.
 */
export function TaskPreview({
  task,
  onClose,
}: {
  task: TaskInput;
  onClose: () => void;
}): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);
  const read = useRef<((taskId: string) => string | null) | null>(null);
  const [runner, setRunner] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [cursor] = useState(() => new CursorStore());
  const [tabMovesFocus, setTabMovesFocus] = useState(false);
  const modelId = `preview-${task.id || 'new-task'}`;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    return () => {
      element.close();
    };
  }, []);

  useEffect(() => {
    let live = true;
    sharedRunner()
      .ready()
      .then(
        () => {
          if (live) setRunner('ready');
        },
        () => {
          if (live) setRunner('failed');
        },
      );
    return () => {
      live = false;
    };
  }, []);

  const run = async (): Promise<void> => {
    if (running || runner !== 'ready') return;
    setRunning(true);
    setProblem(null);
    try {
      const code = read.current?.(modelId) ?? task.starterCode;
      setResult(await sharedRunner().run(code, testsOf(task)));
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="task-preview theme-focus"
      aria-label="Preview: the task as students see it"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="workspace">
        <header className="study-bar">
          <div className="study-id">
            <LogoMark size={30} />
            <div>
              <span className="study-kicker">Preview</span>
              <span className="study-title">What students see</span>
            </div>
          </div>
          <p className="preview-note">
            <Icon name="eye" size={15} /> Try the task here: nothing is saved or recorded.
          </p>
          <div className="study-tools">
            <button type="button" onClick={onClose}>
              <Icon name="x" size={16} /> Close preview
            </button>
          </div>
        </header>
        <div className="panes">
          <article className="brief" aria-labelledby="task-title">
            <div className="brief-scroll">
              <TaskBrief task={task} kicker="Task 1 of 1" />
            </div>
          </article>
          <section className="ide" aria-label="Code">
            <div className="ide-tabs">
              <span className="ide-tab">
                <PythonFileIcon /> main.py
              </span>
              <div className="ide-actions">
                <button
                  type="button"
                  className="run-button"
                  disabled={running || runner !== 'ready'}
                  onClick={() => void run()}
                >
                  {running ? <Spinner /> : <Icon name="play" size={14} />}
                  {running ? 'Running…' : 'Run'}
                </button>
              </div>
            </div>
            {(runner === 'failed' || problem) && (
              <div className="runner-problem">
                <Alert tone="error" title="The code could not run">
                  {problem ?? 'Python could not start in this browser. Try reloading the page.'}
                </Alert>
              </div>
            )}
            <CodeEditor
              taskId={modelId}
              initialCode={task.starterCode}
              onChange={ignore}
              onFocusChange={ignore}
              onRun={() => void run()}
              onReady={(reader) => {
                read.current = reader;
              }}
              onCursor={cursor.set}
              onTabMovesFocus={setTabMovesFocus}
            />
            <RunOutput result={result} />
            <IdeStatus
              runner={runner}
              running={running}
              cursor={cursor}
              tabMovesFocus={tabMovesFocus}
            />
          </section>
        </div>
      </div>
    </dialog>
  );
}
