'use client';

import type { LiveGroup, MemberLabel } from '@tunnelma/shared';
import { MEMBER_LABEL_NAMES } from '@tunnelma/shared';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { useLanguage, useT } from '../../i18n/context';
import type { GroupLive, LiveState } from '../../lib/live/group-live';
import { browserTabFocusKeys } from '../../lib/editor/tab-focus';
import type { UploadState } from '../../lib/logger/uploader';
import { sharedRunner } from '../../lib/runner/shared';
import { StudyController } from '../../lib/study/controller';
import { SupportPoller } from '../../lib/study/support-poll';
import type { ActiveSession } from '../../lib/study/session';
import { browserWorkStore } from '../../lib/study/work';
import { CheckinCard } from '../checkin/checkin-card';
import { HintCard } from '../support/hint-card';
import { Alert } from '../ui/alert';
import { useAnnouncer } from '../ui/announcer';
import { ConfirmDialog } from '../ui/dialog';
import { Icon, PythonFileIcon } from '../ui/icons';
import { LogoMark } from '../ui/logo';
import { Loading, Spinner } from '../ui/spinner';
import { useToast } from '../ui/toast';
import { ChatPanel } from './chat-panel';
import { CursorStore, IdeStatus } from './ide-status';
import { Members } from './members';
import { PromptCard } from './prompt-card';
import { RecordedPanel } from './recorded-panel';
import { RunOutput, runSummary } from './run-output';
import { TaskBrief } from './task-brief';

const CodeEditor = dynamic(() => import('../editor/code-editor'), {
  ssr: false,
  loading: () => <EditorLoading />,
});

function EditorLoading(): ReactNode {
  return (
    <div className="code-editor loading">
      <Loading>{useT().workspace.loadingEditor}</Loading>
    </div>
  );
}

interface Props {
  session: ActiveSession;
  onFinish: (reason: 'finished' | 'left') => void;
  /** The participant withdrew: the page clears this browser and leaves. */
  onWithdrawn: () => Promise<void>;
  /** A group session: the live connection and the group as it is now. */
  live?: GroupLive;
  group?: LiveGroup;
}

const SOLO_STATE: LiveState = {
  phase: { kind: 'connecting' },
  online: true,
  synced: true,
  chat: [],
  pending: [],
};
const noSubscription = (): (() => void) => () => undefined;
const solo = (): LiveState => SOLO_STATE;

/**
 * A hint's Markdown as a screen reader should read it: links as their text, without the marks
 * around code and bold text. An asterisk inside code stays.
 */
function plainText(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replaceAll('`', '');
}

/** "Ctrl+M" as keys. */
function Keys({ keys }: { keys: string }): ReactNode {
  return keys.split('+').map((key, i) => (
    <span key={key}>
      {i > 0 && '+'}
      <kbd>{key}</kbd>
    </span>
  ));
}

export function Workspace({ session, onFinish, onWithdrawn, live, group }: Props): ReactNode {
  const { start, logger } = session;
  const t = useT();
  const language = useLanguage();
  const toast = useToast();
  const [controller] = useState(() => {
    const created = new StudyController({
      sessionId: start.session.id,
      tasks: start.tasks,
      checkins: start.checkins,
      language: start.study.language,
      logger,
      runner: sharedRunner(),
      store: browserWorkStore,
      isVisible: () => document.visibilityState === 'visible',
      ...(live &&
        group && { group: { link: live, position: group.position, solved: group.solved } }),
    });
    // In a group the code is the shared document, whichever task the editor shows.
    if (live) created.attachEditor(live.code);
    return created;
  });
  const liveState = useSyncExternalStore(
    live?.subscribe ?? noSubscription,
    live?.getState ?? solo,
    live?.getState ?? solo,
  );
  const online = liveState.online;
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
  const [tabMovesFocus, setTabMovesFocus] = useState(false);
  const [tabKeys] = useState(browserTabFocusKeys);
  const { announce, region } = useAnnouncer();

  // What appears away from the focus is read out: the result of a run on the task on screen,
  // and each new hint, collaboration prompt and check-in.
  const taskId = controller.tasks[state.position]?.id;
  const result = taskId ? state.results[taskId] : undefined;
  const lastRun = useRef({ taskId, result });
  useEffect(() => {
    const before = lastRun.current;
    lastRun.current = { taskId, result };
    if (result && before.taskId === taskId && before.result !== result) {
      announce(runSummary(result, t));
    }
  }, [taskId, result, announce, t]);
  const seen = useRef(
    new Set([
      ...state.hints.map((hint) => hint.hintId),
      ...state.prompts.map((prompt) => prompt.triggerId),
      ...(state.checkin ? [state.checkin.id] : []),
    ]),
  );
  useEffect(() => {
    const fresh = (id: string): boolean => {
      if (seen.current.has(id)) return false;
      seen.current.add(id);
      return true;
    };
    for (const prompt of state.prompts) {
      if (fresh(prompt.triggerId)) announce(t.announce.prompt(t.prompt.title[prompt.script]));
    }
    for (const hint of state.hints) {
      if (fresh(hint.hintId)) announce(t.announce.hint(plainText(hint.text)));
    }
    if (state.checkin && fresh(state.checkin.id)) {
      announce(t.announce.checkin(start.checkins.prompt));
    }
  }, [state.prompts, state.hints, state.checkin, start.checkins.prompt, announce, t]);

  useEffect(() => {
    controller.start();
    poller.start();
    return () => {
      controller.stop();
      poller.stop();
    };
  }, [controller, poller]);

  // What the rest of the group does reaches this member's controller.
  useEffect(() => {
    if (!live) return;
    return live.listen({
      group: (g) => {
        controller.groupJoined(g);
      },
      task: (position, by) => {
        controller.groupMoved(position, by);
        if (by !== live.participantId) {
          const label = live.labelOf(by);
          const name = label ? MEMBER_LABEL_NAMES[language][label] : t.workspace.someone;
          toast(t.workspace.opened(name, position + 1), 'info');
        }
      },
      run: (by, run, solved) => {
        controller.groupRan(by, run, solved);
      },
      prompt: (prompt) => {
        controller.groupPrompt(prompt);
      },
    });
  }, [live, controller, toast, t, language]);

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
          <Alert tone="warning">{t.workspace.noTasks}</Alert>
        </main>
      </div>
    );
  }
  const solvedCount = tasks.filter((each) => state.solved[each.id]).length;
  const allSolved = solvedCount === tasks.length;
  const solved = state.solved[task.id] ?? false;
  const last = state.position === tasks.length - 1;
  // In a group, moving between tasks and running need the connection.
  const blocked = Boolean(live) && !online;
  const runBy = state.runBy[task.id];
  const memberName = (label: MemberLabel | null): string =>
    label ? MEMBER_LABEL_NAMES[language][label] : t.workspace.anotherMember;

  return (
    <div className="workspace theme-focus">
      {region}
      <header className="study-bar">
        <div className="study-id">
          <LogoMark size={30} />
          <div>
            <span className="study-kicker">
              {start.scheduled.count > 1
                ? t.workspace.kicker(
                    start.scheduled.title,
                    start.session.index,
                    start.scheduled.count,
                  )
                : t.workspace.kickerSolo}
            </span>
            <span className="study-title">{start.study.title}</span>
          </div>
        </div>

        <nav aria-label={t.workspace.tasks} className="task-nav">
          <ol>
            {tasks.map((task, i) => {
              const done = state.solved[task.id] ?? false;
              return (
                <li key={task.id} data-solved={done} data-current={i === state.position}>
                  <button
                    type="button"
                    title={task.title}
                    aria-label={t.workspace.taskButton(i + 1, task.title, done)}
                    aria-current={i === state.position ? 'step' : undefined}
                    data-solved={done}
                    disabled={blocked}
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
          {group && <Members group={group} online={online} />}
          {live && !online ? (
            <span className="pill" data-tone="warn" role="status">
              {t.workspace.reconnecting}
            </span>
          ) : (
            <span
              className="pill"
              data-tone={upload === 'ok' ? 'ok' : upload === 'retrying' ? 'warn' : 'bad'}
              role="status"
            >
              {t.workspace.upload[upload]}
            </span>
          )}
          <RecordedPanel
            participantCode={start.participantCode}
            token={session.participant.token}
            group={Boolean(live)}
            generatedHints={start.generatedHints}
            onWithdrawn={async () => {
              poller.stop();
              controller.stop();
              await onWithdrawn();
            }}
          />
          <span className="participant-chip" title={t.workspace.participantCode}>
            <Icon name="user" size={15} />
            <span className="visually-hidden">{t.workspace.takePartAs}</span>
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
            {t.workspace.finish}
          </button>
        </div>
      </header>

      {upload !== 'ok' && (
        <div className="study-banner">
          <Alert tone={upload === 'retrying' ? 'warning' : 'error'}>
            {t.workspace.uploadText[upload]}
          </Alert>
        </div>
      )}
      {blocked && (
        <div className="study-banner">
          <Alert tone="warning">{t.workspace.groupDown}</Alert>
        </div>
      )}

      <div className="panes">
        <div className="side">
          <article className="brief" aria-labelledby="task-title" data-signal-area="task">
            <div className="brief-scroll">
              <TaskBrief
                task={task}
                kicker={t.workspace.taskOf(state.position + 1, tasks.length)}
                badges={
                  solved && (
                    <span className="chip solved-chip">
                      <Icon name="check" size={14} /> {t.workspace.solved}
                    </span>
                  )
                }
                notes={
                  (state.hints.length > 0 || state.prompts.length > 0) && (
                    <div className="hints">
                      {state.prompts.map((prompt) => (
                        <PromptCard
                          key={prompt.triggerId}
                          prompt={prompt}
                          waiting={state.waitingRun?.triggerId === prompt.triggerId}
                          onRunNow={() => {
                            void controller.runNow(prompt.triggerId);
                          }}
                          onAcknowledge={() => {
                            controller.acknowledgePrompt(prompt.triggerId);
                          }}
                          onDismiss={() => {
                            controller.dismissPrompt(prompt.triggerId);
                          }}
                        />
                      ))}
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
                disabled={state.position === 0 || blocked}
                onClick={() => {
                  controller.open(state.position - 1);
                }}
              >
                <Icon name="arrow-left" size={16} /> {t.workspace.previous}
              </button>
              <button
                type="button"
                className="nav-next"
                data-ready={solved && !last}
                disabled={last || blocked}
                onClick={() => {
                  controller.open(state.position + 1);
                }}
              >
                {t.workspace.next} <Icon name="arrow-right" size={16} />
              </button>
            </footer>
          </article>
          {live && group?.chat && (
            <ChatPanel
              live={live}
              state={liveState}
              taskId={task.id}
              taskName={(taskId) => {
                const index = tasks.findIndex((task) => task.id === taskId);
                return index < 0 ? t.workspace.anotherTask : t.workspace.task(index + 1);
              }}
            />
          )}
        </div>

        <section className="ide" aria-label={t.workspace.code}>
          <div className="ide-tabs">
            <span className="ide-tab">
              <PythonFileIcon /> main.py
            </span>
            <div className="ide-actions">
              <button
                type="button"
                className="run-button"
                disabled={state.running || state.runner !== 'ready' || blocked}
                onClick={() => {
                  void controller.run();
                }}
              >
                {state.running ? <Spinner /> : <Icon name="play" size={14} />}
                {state.running
                  ? t.workspace.running
                  : state.waitingRun
                    ? t.workspace.runNow
                    : t.workspace.run}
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
                <kbd>Ctrl</kbd>+<kbd>Enter</kbd> {t.workspace.or} <kbd>⌘</kbd>+<kbd>Enter</kbd>{' '}
                {t.workspace.alsoRuns}
              </span>
            )}
            <span className="ide-hint">
              <Keys keys={tabKeys} /> {t.workspace.tabLeaves}
            </span>
          </div>
          {state.problem && (
            <div className="runner-problem">
              <Alert tone="warning">
                {t.workspace.offline}{' '}
                <button
                  type="button"
                  className="link-button small"
                  onClick={() => {
                    controller.dismissProblem();
                  }}
                >
                  {t.common.ok}
                </button>
              </Alert>
            </div>
          )}
          {state.runner === 'failed' && (
            <div className="runner-problem">
              <Alert tone="error" title={t.workspace.pythonFailedTitle}>
                {t.workspace.pythonFailed(state.runnerError ?? null)}
              </Alert>
            </div>
          )}
          <CodeEditor
            taskId={task.id}
            initialCode={controller.initialCode(task.id)}
            {...(live && { shared: live })}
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
              if (!live) controller.attachEditor(read);
            }}
            onCursor={cursor.set}
            onTabMovesFocus={(on) => {
              setTabMovesFocus(on);
              announce(on ? t.announce.tabMovesFocus : t.announce.tabIndents);
            }}
          />
          <RunOutput
            result={state.results[task.id]}
            {...(runBy && { by: memberName(live?.labelOf(runBy) ?? null) })}
          />
          <IdeStatus
            runner={state.runner}
            running={state.running}
            cursor={cursor}
            tabMovesFocus={tabMovesFocus}
          />
        </section>
      </div>

      <ConfirmDialog
        open={confirming}
        title={t.workspace.finishTitle(allSolved)}
        icon="flag"
        tone={allSolved ? 'ok' : 'accent'}
        confirmLabel={t.workspace.finishConfirm}
        cancelLabel={t.workspace.keepWorking}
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
            ? t.workspace.solvedAll(Boolean(live))
            : t.workspace.solvedSome(Boolean(live), solvedCount, tasks.length)}{' '}
          {t.workspace.noReturn}
          {live && ` ${t.workspace.othersCarryOn}`}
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
