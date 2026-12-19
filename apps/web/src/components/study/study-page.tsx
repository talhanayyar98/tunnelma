'use client';

import type { ProgressResponse } from '@tunnelma/shared';
import { ProgressResponse as ProgressSchema } from '@tunnelma/shared';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { LanguageProvider, useDocumentTitle, useT } from '../../i18n/context';
import { browserLanguage, errorText } from '../../i18n/language';
import { api, ApiRequestError } from '../../lib/api';
import { Logger } from '../../lib/logger/logger';
import type { StoredParticipant } from '../../lib/participant';
import { clearParticipant, loadParticipant, withdrawnPath } from '../../lib/participant';
import { isFramed } from '../../lib/framed';
import { disposeSharedRunner } from '../../lib/runner/shared';
import type { LabSignals } from '../../lib/signals';
import type { FaceSensor } from '../../lib/signals/face/sensor';
import type { ActiveSession } from '../../lib/study/session';
import {
  acquireSession,
  forgetSession,
  loggerOptions,
  releaseSession,
} from '../../lib/study/session';
import { nextSession, saveFinished } from '../../lib/study/finished';
import { browserWorkStore } from '../../lib/study/work';
import { useBeforeUnload } from '../../lib/use-before-unload';
import { QuestionnaireRunner } from '../questionnaire/questionnaire-runner';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { SiteHeader } from '../ui/site-header';
import { Loading, Spinner } from '../ui/spinner';
import { StateCard } from '../ui/state-card';
import { GroupSession } from './group-session';
import { OwnTabCard } from './own-tab-card';
import { Workspace } from './workspace';

/** Lab code, loaded only for a session that records webcam features. */
const CameraCheck = dynamic(() => import('../lab/camera-check').then((m) => m.CameraCheck), {
  ssr: false,
  loading: () => <PreparingCamera />,
});

function PreparingCamera(): ReactNode {
  return <Loading>{useT().study.preparingCamera}</Loading>;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'locked' }
  /** rejoin: the token is unknown. back: the schedule says no (not open yet, or all done). */
  | { kind: 'error'; error: unknown; rejoin: boolean; back: boolean }
  /** Questionnaires to answer before the tasks. */
  | { kind: 'before'; session: ActiveSession }
  /** Webcam features are on: the camera check comes before the tasks. */
  | { kind: 'camera'; session: ActiveSession }
  /** Lab signals are on, but the page is in a course platform's frame: it continues in a tab. */
  | { kind: 'ownTab' }
  /** The tasks; `face` is the running face sensor if the camera check turned it on. */
  | { kind: 'ready'; session: ActiveSession; face: FaceSensor | null }
  /** The session has ended; its questionnaires come before the thank-you page. */
  | {
      kind: 'after';
      session: ActiveSession;
      progress: ProgressResponse;
      pending: NonNullable<ProgressResponse['pending']>;
    }
  | {
      kind: 'finishing';
      session: ActiveSession;
      reason: 'finished' | 'left';
      problem: string | null;
    };

/**
 * Rendered only in the browser: it reads the participant from localStorage, with the study's
 * language.
 */
export default function StudyPage({ study }: { study: string }): ReactNode {
  const [participant] = useState(() => loadParticipant(study));
  return (
    <LanguageProvider language={participant?.language ?? browserLanguage()}>
      {participant ? <Session study={study} participant={participant} /> : <NotJoined />}
    </LanguageProvider>
  );
}

function NotJoined(): ReactNode {
  const t = useT();
  useDocumentTitle('tasks');
  return (
    <Frame>
      <StateCard
        icon="key"
        title={t.progress.notJoinedTitle}
        actions={
          <>
            <Link className="button primary" href="/join?with=personal">
              {t.join.havePersonalCode} <Icon name="arrow-right" />
            </Link>
            <Link className="button" href="/join">
              {t.join.enterStudyCode}
            </Link>
          </>
        }
      >
        <p>{t.study.notJoinedText}</p>
      </StateCard>
    </Frame>
  );
}

function Session({
  study,
  participant,
}: {
  study: string;
  participant: StoredParticipant;
}): ReactNode {
  const t = useT();
  useDocumentTitle('tasks');
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  // Work is kept in this browser either way, but closing the tab ends nothing cleanly: ask first.
  useBeforeUnload(
    phase.kind !== 'loading' &&
      phase.kind !== 'locked' &&
      phase.kind !== 'error' &&
      phase.kind !== 'ownTab',
  );

  useEffect(() => {
    let active = true;
    acquireSession(participant).then(
      (outcome) => {
        if (!active) return;
        if (outcome.kind === 'locked') setPhase(outcome);
        else if (needsOwnTab(outcome.session)) {
          void handOver(outcome.session);
          setPhase({ kind: 'ownTab' });
        } else if (outcome.session.start.questionnaires.length > 0) {
          setPhase({ kind: 'before', session: outcome.session });
        } else setPhase(tasksOrCamera(outcome.session));
      },
      (error: unknown) => {
        if (!active) return;
        // The last session's questionnaires come first: the progress page asks them.
        if (error instanceof ApiRequestError && error.code === 'questionnaire_pending') {
          router.replace(`/study/${study}`);
          return;
        }
        // The server does not know this participant (any more): joining again is the way back.
        const rejoin = error instanceof ApiRequestError && error.status === 401;
        const back = error instanceof ApiRequestError && error.status === 409;
        if (rejoin) clearParticipant();
        setPhase({ kind: 'error', error, rejoin, back });
      },
    );
    return () => {
      active = false;
      releaseSession(participant);
    };
  }, [participant, router, study]);

  // Lab signals run while the tasks are on screen. Started once: they stop when the session
  // finishes or the participant withdraws (or with the tab).
  const signals = useRef<Promise<LabSignals | null> | null>(null);
  useEffect(() => {
    if (phase.kind !== 'ready' || signals.current) return;
    const { session, face } = phase;
    const { mouse } = session.start.signals;
    if (!mouse && !face) return;
    signals.current = import('../../lib/signals').then(
      ({ startSignals }) => startSignals(session.logger, { mouse, face }),
      (error: unknown) => {
        console.error('lab signals could not load', error);
        void face?.stop();
        return null;
      },
    );
  }, [phase]);
  const stopSignals = async (): Promise<void> => {
    const running = signals.current;
    signals.current = null;
    await (await running)?.stop();
  };

  /**
   * Sends every event, ends the session on the server, asks the questionnaires that follow it and
   * shows the thank-you page.
   */
  const complete = async (
    session: ActiveSession,
    reason: 'finished' | 'left',
    retry: boolean,
  ): Promise<void> => {
    setPhase({ kind: 'finishing', session, reason, problem: null });
    // The last signal windows go out with the rest.
    await stopSignals();
    const logger = retry
      ? await Logger.open({ ...loggerOptions(session.participant, session.start), live: false })
      : session.logger;
    const sent = await logger.finish();
    if (!sent) {
      setPhase({
        kind: 'finishing',
        session,
        reason,
        problem: t.study.notSent,
      });
      return;
    }
    try {
      await api(`/sessions/${session.start.session.id}/end`, {
        method: 'POST',
        token: session.participant.token,
        body: { reason },
      });
    } catch (error) {
      setPhase({ kind: 'finishing', session, reason, problem: errorText(error, t) });
      return;
    }
    // What the thank-you page tells them: the next session, and the code to come back with.
    const progress = await api('/participants/me', {
      token: session.participant.token,
      schema: ProgressSchema,
    }).catch(() => null);
    const pending = progress?.pending;
    if (progress && pending?.sessionId === session.start.session.id) {
      setPhase({ kind: 'after', session, progress, pending });
      return;
    }
    thank(session, progress);
  };

  /** After withdrawing: removes everything of the participant from this browser and leaves. */
  const withdrawn = async (session: ActiveSession): Promise<void> => {
    await stopSignals();
    await session.logger.discard().catch(() => undefined);
    browserWorkStore.clear(session.start.session.id);
    clearParticipant();
    forgetSession();
    disposeSharedRunner();
    router.replace(withdrawnPath(study, participant.language));
  };

  /** Forgets the participant in this browser and shows the thank-you page. */
  const thank = (session: ActiveSession, progress: ProgressResponse | null): void => {
    saveFinished({
      study,
      language: participant.language,
      participantCode: session.start.participantCode,
      personalCode: session.participant.personalCode,
      sessions: progress?.sessions.length ?? session.start.scheduled.count,
      done:
        progress?.sessions.filter((s) => s.state === 'done').length ?? session.start.session.index,
      next: progress ? nextSession(progress) : null,
    });
    browserWorkStore.clear(session.start.session.id);
    clearParticipant();
    forgetSession();
    disposeSharedRunner();
    router.replace(`/study/${study}/done`);
  };

  switch (phase.kind) {
    case 'loading':
      return (
        <Frame>
          <Loading>{t.study.starting}</Loading>
        </Frame>
      );
    case 'locked':
      return (
        <Frame>
          <StateCard icon="copy" tone="accent" title={t.study.lockedTitle}>
            <p>{t.study.lockedText}</p>
          </StateCard>
        </Frame>
      );
    case 'ownTab':
      return (
        <Frame>
          <OwnTabCard text={t.ownTab.session} />
        </Frame>
      );
    case 'error':
      return (
        <Frame>
          <StateCard
            icon="alert"
            tone="bad"
            title={t.study.startFailed}
            actions={
              phase.rejoin ? (
                <Link className="button primary" href="/join?with=personal">
                  {t.study.joinAgain}
                </Link>
              ) : phase.back ? (
                <Link className="button primary" href={`/study/${study}`}>
                  <Icon name="arrow-left" /> {t.study.yourSessions}
                </Link>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    window.location.reload();
                  }}
                >
                  <Icon name="refresh" /> {t.common.tryAgain}
                </button>
              )
            }
          >
            <p role="alert">{errorText(phase.error, t)}</p>
          </StateCard>
        </Frame>
      );
    case 'before':
    case 'after': {
      const { start, participant: who } = phase.session;
      const index = start.scheduled.count > 1 ? start.session.index : null;
      return (
        <Frame>
          <QuestionnaireRunner
            forms={phase.kind === 'before' ? start.questionnaires : phase.pending.questionnaires}
            sessionId={start.session.id}
            token={who.token}
            context={phase.kind === 'before' ? t.study.before(index) : t.study.after(index)}
            onDone={() => {
              if (phase.kind === 'before') setPhase(tasksOrCamera(phase.session));
              else thank(phase.session, phase.progress);
            }}
          />
        </Frame>
      );
    }
    case 'camera':
      return (
        <Frame>
          <CameraCheck
            blendshapes={phase.session.start.signals.faceBlendshapes}
            onDone={(face) => {
              setPhase({ kind: 'ready', session: phase.session, face });
            }}
          />
        </Frame>
      );
    case 'ready': {
      const { start } = phase.session;
      const props = {
        session: phase.session,
        onFinish: (reason: 'finished' | 'left') => {
          void complete(phase.session, reason, false);
        },
        onWithdrawn: () => withdrawn(phase.session),
      };
      // A group condition, unless this member already chose to work alone.
      return start.groupSize > 1 && start.session.groupState !== 'alone' ? (
        <GroupSession study={study} {...props} />
      ) : (
        <Workspace {...props} />
      );
    }
    case 'finishing':
      return (
        <Frame>
          {phase.problem ? (
            <StateCard
              icon="cloud-off"
              tone="accent"
              title={t.study.finishing}
              actions={
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    void complete(phase.session, phase.reason, true);
                  }}
                >
                  <Icon name="refresh" /> {t.common.tryAgain}
                </button>
              }
            >
              <Alert tone="error">{phase.problem}</Alert>
            </StateCard>
          ) : (
            <StateCard icon="cloud" title={t.study.finishing}>
              <p className="saving" role="status">
                <Spinner /> {t.study.saving}
              </p>
            </StateCard>
          )}
        </Frame>
      );
  }
}

/** The tasks, or first the camera check if the session records webcam features. */
function tasksOrCamera(session: ActiveSession): Phase {
  return session.start.signals.face
    ? { kind: 'camera', session }
    : { kind: 'ready', session, face: null };
}

/**
 * Webcam or mouse features need the study in a tab of its own, not in a course platform's frame
 * (ADR 0022): the camera needs the platform's permission, and the mouse is seen only in the frame.
 */
function needsOwnTab(session: ActiveSession): boolean {
  const { face, mouse } = session.start.signals;
  return (face || mouse) && isFramed();
}

/**
 * The session continues in the new tab: send what this page logged (its start), then record
 * nothing more here, so the session has one page writing to it.
 */
async function handOver(session: ActiveSession): Promise<void> {
  await session.logger.flush().catch(() => undefined);
  session.logger.close();
  forgetSession();
}

/**
 * The pages around the task view, in its dark theme. The logo is not a link: leaving is done with
 * "Finish".
 */
function Frame({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="theme-focus focus-frame">
      <SiteHeader brandHref={null} />
      <main className="page">{children}</main>
    </div>
  );
}
