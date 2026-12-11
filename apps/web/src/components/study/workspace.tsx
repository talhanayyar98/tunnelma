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
import { Alert } from '../ui/alert';
import { ConfirmDialog } from '../ui/dialog';
import { Icon } from '../ui/icons';
import { LogoMark } from '../ui/logo';
import { Loading, Spinner } from '../ui/spinner';
import { RecordedPanel } from './recorded-panel';
import { RunOutput } from './run-output';

const CodeEditor = dynamic(() => import('../editor/code-editor'), {
  ssr: false,
  loading: () => (
    <div className="code-editor loading">
      <Loading>Loading the editor…</Loading>
    </div>
  ),
});

/** In the header; the banner below it explains the two problem states. */
const UPLOAD_LABEL: Record<UploadState, string> = {
  ok: 'Saved',
  retrying: 'Offline',
  stopped: 'Not saving',
};

const UPLOAD_TEXT: Record<Exclude<UploadState, 'ok'>, string> = {
  retrying: 'Offline: your work is kept in this browser and sent when the connection is back.',
  stopped: 'The server no longer accepts this session.',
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
      <main className="page">
        <h1>{start.study.title}</h1>
        <Alert tone="warning">This study has no tasks yet. Please ask the research team.</Alert>
      </main>
    );
  }
  const solvedCount = tasks.filter((t) => state.solved[t.id]).length;
  const allSolved = solvedCount === tasks.length;

  return (
    <div className="workspace">
      <header className="study-bar">
        <div className="study-id">
          <LogoMark size={30} />
          <div>
            <span className="study-kicker">Tunnelma study</span>
            <span className="study-title">{start.study.title}</span>
          </div>
        </div>

        <nav aria-label="Tasks" className="task-nav">
          <ol>
            {tasks.map((t, i) => {
              const solved = state.solved[t.id] ?? false;
              return (
                <li key={t.id} data-solved={solved} data-current={i === state.position}>
                  <button
                    type="button"
                    title={t.title}
                    aria-label={`Task ${String(i + 1)}: ${t.title}${solved ? ' (solved)' : ''}`}
                    aria-current={i === state.position ? 'step' : undefined}
                    data-solved={solved}
                    onClick={() => {
                      controller.open(i);
                    }}
                  >
                    {solved ? <Icon name="check" size={15} /> : i + 1}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="study-tools">
          <span
            className="pill"
            data-tone={upload === 'ok' ? 'ok' : upload === 'retrying' ? 'warn' : 'bad'}
            role="status"
          >
            {UPLOAD_LABEL[upload]}
          </span>
          <RecordedPanel participantCode={start.participantCode} />
          <span className="participant-chip" title="Your participant code">
            <Icon name="user" size={15} />
            <span className="visually-hidden">You take part as </span>
            {start.participantCode}
          </span>
          <button
            type="button"
            className="accent"
            onClick={() => {
              setConfirming(true);
            }}
          >
            <Icon name="flag" size={16} />
            Finish
          </button>
        </div>
      </header>

      {upload !== 'ok' && (
        <div className="study-banner">
          <Alert tone={upload === 'retrying' ? 'warning' : 'error'}>{UPLOAD_TEXT[upload]}</Alert>
        </div>
      )}

      <div className="panes">
        <article className="task-pane pane">
          <div className="task-meta">
            <span className="task-count">
              Task {state.position + 1} of {tasks.length}
            </span>
            <span className="chip" data-difficulty={task.difficulty}>
              {task.difficulty}
            </span>
            {state.solved[task.id] && (
              <span className="chip solved-chip">
                <Icon name="check" size={14} /> solved
              </span>
            )}
          </div>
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
              <Icon name="arrow-left" size={16} /> Previous task
            </button>
            <button
              type="button"
              disabled={state.position === tasks.length - 1}
              onClick={() => {
                controller.open(state.position + 1);
              }}
            >
              Next task <Icon name="arrow-right" size={16} />
            </button>
          </div>
        </article>

        <section className="code-pane pane" aria-label="Code">
          <div className="code-toolbar">
            <span className="file-tab">
              <Icon name="file" size={16} /> main.py
            </span>
            <span className="runner-hint">
              {state.runner === 'loading' ? (
                <>
                  <Spinner /> Starting Python… (the first time takes a few seconds)
                </>
              ) : state.runner === 'ready' ? (
                <>
                  <kbd>Ctrl</kbd>+<kbd>Enter</kbd> or <kbd>⌘</kbd>+<kbd>Enter</kbd> also runs the
                  code
                </>
              ) : null}
            </span>
            <button
              type="button"
              className="primary run-button"
              disabled={state.running || state.runner !== 'ready'}
              onClick={() => {
                void controller.run();
              }}
            >
              {state.running ? <Spinner /> : <Icon name="play" size={14} />}
              {state.running ? 'Running…' : 'Run'}
            </button>
          </div>
          {state.runner === 'failed' && (
            <div className="runner-problem">
              <Alert tone="error" title="Python could not start in this browser">
                Try reloading the page. ({state.runnerError ?? 'unknown error'})
              </Alert>
            </div>
          )}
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
          <RunOutput result={state.results[task.id]} />
        </section>
      </div>

      <ConfirmDialog
        open={confirming}
        title={allSolved ? 'Finish the session?' : 'Finish anyway?'}
        icon="flag"
        tone={allSolved ? 'ok' : 'accent'}
        confirmLabel="Finish the session"
        cancelLabel="Keep working"
        onConfirm={() => {
          setConfirming(false);
          onFinish(controller.finish());
        }}
        onCancel={() => {
          setConfirming(false);
        }}
      >
        <p>
          {allSolved
            ? 'You solved every task.'
            : `You have solved ${String(solvedCount)} of ${String(tasks.length)} tasks.`}{' '}
          You can’t come back to the tasks afterwards.
        </p>
        <div className="finish-meter" aria-hidden="true">
          <i style={{ width: `${String((solvedCount / tasks.length) * 100)}%` }} />
        </div>
      </ConfirmDialog>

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
