'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { UploadState } from '../../lib/logger/uploader';
import { sharedRunner } from '../../lib/runner/shared';
import { StudyController } from '../../lib/study/controller';
import { SupportPoller } from '../../lib/study/support-poll';
import type { ActiveSession } from '../../lib/study/session';
import { browserWorkStore } from '../../lib/study/work';
import { CheckinCard } from '../checkin/checkin-card';
import { HintCard } from '../support/hint-card';
import { Alert } from '../ui/alert';
import { ConfirmDialog } from '../ui/dialog';
import { Icon, PythonFileIcon } from '../ui/icons';
import { LogoMark } from '../ui/logo';
import { Loading, Spinner } from '../ui/spinner';
import { CursorStore, IdeStatus } from './ide-status';
import { RecordedPanel } from './recorded-panel';
import { RunOutput } from './run-output';
import { TaskBrief } from './task-brief';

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

interface Props {
  session: ActiveSession;
  onFinish: (reason: 'finished' | 'left') => void;
  /** The participant withdrew: the page clears this browser and leaves. */
  onWithdrawn: () => Promise<void>;
}

export function Workspace({ session, onFinish, onWithdrawn }: Props): ReactNode {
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
  const [poller] = useState(
    () =>
      new SupportPoller({
        sessionId: start.session.id,
        token: session.participant.token,
        logger,
        onHints: (hints) => {
          controller.hintsArrived(hints);
        },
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
  const [cursor] = useState(() => new CursorStore());

  useEffect(() => {
    controller.start();
    poller.start();
    return () => {
      controller.stop();
      poller.stop();
    };
  }, [controller, poller]);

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
      <div className="theme-focus focus-frame">
        <main className="page">
          <h1>{start.study.title}</h1>
          <Alert tone="warning">This study has no tasks yet. Please ask the research team.</Alert>
        </main>
      </div>
    );
  }
  const solvedCount = tasks.filter((t) => state.solved[t.id]).length;
  const allSolved = solvedCount === tasks.length;
  const solved = state.solved[task.id] ?? false;
  const last = state.position === tasks.length - 1;

  return (
    <div className="workspace theme-focus">
      <header className="study-bar">
        <div className="study-id">
          <LogoMark size={30} />
          <div>
            <span className="study-kicker">
              {start.scheduled.count > 1
                ? `${start.scheduled.title} · session ${String(start.session.index)} of ${String(start.scheduled.count)}`
                : 'Tunnelma study'}
            </span>
            <span className="study-title">{start.study.title}</span>
          </div>
        </div>

        <nav aria-label="Tasks" className="task-nav">
          <ol>
            {tasks.map((t, i) => {
              const done = state.solved[t.id] ?? false;
              return (
                <li key={t.id} data-solved={done} data-current={i === state.position}>
                  <button
                    type="button"
                    title={t.title}
                    aria-label={`Task ${String(i + 1)}: ${t.title}${done ? ' (solved)' : ''}`}
                    aria-current={i === state.position ? 'step' : undefined}
                    data-solved={done}
                    onClick={() => {
                      controller.open(i);
                    }}
                  >
                    {i + 1}
                    {done && (
                      <span className="tick" aria-hidden="true">
                        <Icon name="check" size={10} />
                      </span>
                    )}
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
          <RecordedPanel
            participantCode={start.participantCode}
            token={session.participant.token}
            onWithdrawn={async () => {
              poller.stop();
              controller.stop();
              await onWithdrawn();
            }}
          />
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
        <article className="brief" aria-labelledby="task-title">
          <div className="brief-scroll">
            <TaskBrief
              task={task}
              kicker={`Task ${String(state.position + 1)} of ${String(tasks.length)}`}
              badges={
                solved && (
                  <span className="chip solved-chip">
                    <Icon name="check" size={14} /> solved
                  </span>
                )
              }
              notes={
                state.hints.length > 0 && (
                  <div className="hints">
                    {state.hints.map((hint) => (
                      <HintCard
                        key={hint.hintId}
                        hint={hint}
                        onRate={(rating) => {
                          controller.rateHint(hint.hintId, rating);
                        }}
                        onDismiss={() => {
                          controller.dismissHint(hint.hintId);
                        }}
                      />
                    ))}
                  </div>
                )
              }
            />
          </div>
          <footer className="brief-nav">
            <button
              type="button"
              className="nav-prev"
              disabled={state.position === 0}
              onClick={() => {
                controller.open(state.position - 1);
              }}
            >
              <Icon name="arrow-left" size={16} /> Previous task
            </button>
            <button
              type="button"
              className="nav-next"
              data-ready={solved && !last}
              disabled={last}
              onClick={() => {
                controller.open(state.position + 1);
              }}
            >
              Next task <Icon name="arrow-right" size={16} />
            </button>
          </footer>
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
                disabled={state.running || state.runner !== 'ready'}
                onClick={() => {
                  void controller.run();
                }}
              >
                {state.running ? <Spinner /> : <Icon name="play" size={14} />}
                {state.running ? 'Running…' : 'Run'}
              </button>
            </div>
          </div>
          <div className="ide-crumbs">
            <span>{task.id}</span>
            <Icon name="chevron-right" size={13} />
            <PythonFileIcon size={13} />
            <span className="here">main.py</span>
            {state.runner === 'ready' && (
              <span className="ide-hint">
                <kbd>Ctrl</kbd>+<kbd>Enter</kbd> or <kbd>⌘</kbd>+<kbd>Enter</kbd> also runs the code
              </span>
            )}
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
            onCursor={cursor.set}
          />
          <RunOutput result={state.results[task.id]} />
          <IdeStatus runner={state.runner} running={state.running} cursor={cursor} />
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
