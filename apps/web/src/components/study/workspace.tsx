'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { UploadState } from '../../lib/logger/uploader';
import { sharedRunner } from '../../lib/runner/shared';
import { StudyController } from '../../lib/study/controller';
import type { ActiveSession } from '../../lib/study/session';
import { browserWorkStore } from '../../lib/study/work';
import { CheckinCard } from '../checkin/checkin-card';
import { Markdown } from '../markdown';
import { RecordedPanel } from './recorded-panel';
import { RunOutput } from './run-output';

const CodeEditor = dynamic(() => import('../editor/code-editor'), {
  ssr: false,
  loading: () => <div className="code-editor loading">Loading the editor…</div>,
});

const UPLOAD_TEXT: Record<UploadState, string> = {
  ok: 'Saved',
  retrying: 'Offline: your work is kept in this browser and sent when the connection is back',
  stopped: 'The server no longer accepts this session',
};

/** Prompts usually start with the task title as a heading; the page shows the title already. */
function promptBody(prompt: string, title: string): string {
  const [first = '', ...rest] = prompt.split('\n');
  return first.trim() === `# ${title}` ? rest.join('\n').trimStart() : prompt;
}

interface Props {
  session: ActiveSession;
  onFinish: (reason: 'finished' | 'left') => void;
}

export function Workspace({ session, onFinish }: Props): ReactNode {
  const { start, logger } = session;
  const [controller] = useState(
    () =>
      new StudyController({
        sessionId: start.session.id,
        tasks: start.tasks,
        checkins: start.checkins,
        logger,
        runner: sharedRunner(),
        store: browserWorkStore,
        isVisible: () => document.visibilityState === 'visible',
      }),
  );
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );
  const [upload, setUpload] = useState<UploadState>(logger.uploadState);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    controller.start();
    return () => {
      controller.stop();
    };
  }, [controller]);

  useEffect(() => {
    const timer = setInterval(() => {
      setUpload(logger.uploadState);
    }, 2_000);
    return () => {
      clearInterval(timer);
    };
  }, [logger]);

  const { tasks } = controller;
  const task = tasks[state.position];
  if (!task) {
    return (
      <main>
        <h1>{start.study.title}</h1>
        <p>This study has no tasks yet. Please ask the research team.</p>
      </main>
    );
  }
  const solvedCount = tasks.filter((t) => state.solved[t.id]).length;
  const runnerText =
    state.runner === 'loading'
      ? 'Starting Python… (the first time takes a few seconds)'
      : state.runner === 'failed'
        ? `Python could not start in this browser. Try reloading the page. (${state.runnerError ?? 'unknown error'})`
        : 'Ctrl+Enter or ⌘+Enter also runs the code.';

  return (
    <div className="workspace">
      <header className="study-bar">
        <span className="study-title">{start.study.title}</span>
        <nav aria-label="Tasks" className="task-nav">
          {tasks.map((t, i) => (
            <button
              key={t.id}
              type="button"
              title={t.title}
              aria-label={`Task ${String(i + 1)}: ${t.title}${state.solved[t.id] ? ' (solved)' : ''}`}
              aria-current={i === state.position ? 'step' : undefined}
              data-solved={state.solved[t.id] ?? false}
              onClick={() => {
                controller.open(i);
              }}
            >
              {i + 1}
              {state.solved[t.id] && <span aria-hidden="true"> ✓</span>}
            </button>
          ))}
        </nav>
        <span className="upload" data-state={upload} role="status">
          {UPLOAD_TEXT[upload]}
        </span>
        <RecordedPanel participantCode={start.participantCode} />
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Finish
        </button>
      </header>

      {confirming && (
        <div className="confirm" role="alertdialog" aria-label="Finish the session">
          <p>
            {solvedCount === tasks.length
              ? 'You solved every task. Finish the session?'
              : `You have solved ${String(solvedCount)} of ${String(tasks.length)} tasks. Finish anyway?`}{' '}
            You can’t come back to the tasks afterwards.
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              onFinish(controller.finish());
            }}
          >
            Finish the session
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
            }}
          >
            Keep working
          </button>
        </div>
      )}

      <div className="panes">
        <article className="task-pane">
          <p className="muted">
            Task {state.position + 1} of {tasks.length} · {task.difficulty}
            {state.solved[task.id] && ' · solved ✓'}
          </p>
          <h1>{task.title}</h1>
          <Markdown>{promptBody(task.prompt, task.title)}</Markdown>
          <div className="task-steps">
            <button
              type="button"
              disabled={state.position === 0}
              onClick={() => {
                controller.open(state.position - 1);
              }}
            >
              ← Previous task
            </button>
            <button
              type="button"
              disabled={state.position === tasks.length - 1}
              onClick={() => {
                controller.open(state.position + 1);
              }}
            >
              Next task →
            </button>
          </div>
        </article>

        <section className="code-pane" aria-label="Code">
          <CodeEditor
            taskId={task.id}
            initialCode={controller.initialCode(task.id)}
            onChange={(changes) => {
              controller.edited(changes);
            }}
            onFocusChange={(focused) => {
              controller.focusChanged(focused);
            }}
            onRun={() => {
              void controller.run();
            }}
            onReady={(read) => {
              controller.attachEditor(read);
            }}
          />
          <div className="run-bar">
            <button
              type="button"
              className="primary"
              disabled={state.running || state.runner !== 'ready'}
              onClick={() => {
                void controller.run();
              }}
            >
              {state.running ? 'Running…' : 'Run'}
            </button>
            <span className="muted">{runnerText}</span>
          </div>
          <RunOutput result={state.results[task.id]} />
        </section>
      </div>

      {state.checkin && (
        <CheckinCard
          key={state.checkin.id}
          checkin={state.checkin}
          config={start.checkins}
          onAnswer={(answer) => {
            controller.answerCheckin(answer);
          }}
          onDismiss={() => {
            controller.dismissCheckin();
          }}
        />
      )}
    </div>
  );
}
