'use client';

import { ProgressResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { Logger } from '../../lib/logger/logger';
import { clearParticipant, loadParticipant } from '../../lib/participant';
import { disposeSharedRunner } from '../../lib/runner/shared';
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
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { SiteHeader } from '../ui/site-header';
import { Loading, Spinner } from '../ui/spinner';
import { StateCard } from '../ui/state-card';
import { Workspace } from './workspace';

type Phase =
  | { kind: 'loading' }
  | { kind: 'locked' }
  /** rejoin: the token is unknown. back: the schedule says no (not open yet, or all done). */
  | { kind: 'error'; message: string; rejoin: boolean; back: boolean }
  | { kind: 'ready'; session: ActiveSession }
  | {
      kind: 'finishing';
      session: ActiveSession;
      reason: 'finished' | 'left';
      problem: string | null;
    };

/** Rendered only in the browser: it reads the participant from localStorage. */
export default function StudyPage({ studyId }: { studyId: string }): ReactNode {
  const router = useRouter();
  const [participant] = useState(() => loadParticipant(studyId));
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  // Work is kept in this browser either way, but closing the tab ends nothing cleanly: ask first.
  useBeforeUnload(phase.kind === 'ready' || phase.kind === 'finishing');

  useEffect(() => {
    if (!participant) return;
    let active = true;
    acquireSession(participant).then(
      (outcome) => {
        if (!active) return;
        setPhase(outcome.kind === 'locked' ? outcome : { kind: 'ready', session: outcome.session });
      },
      (error: unknown) => {
        if (!active) return;
        // The server does not know this participant (any more): joining again is the way back.
        const rejoin = error instanceof ApiRequestError && error.status === 401;
        const back = error instanceof ApiRequestError && error.status === 409;
        if (rejoin) clearParticipant();
        setPhase({ kind: 'error', message: errorMessage(error), rejoin, back });
      },
    );
    return () => {
      active = false;
      releaseSession(participant);
    };
  }, [participant]);

  /** Sends every event, ends the session on the server and shows the thank-you page. */
  const complete = async (
    session: ActiveSession,
    reason: 'finished' | 'left',
    retry: boolean,
  ): Promise<void> => {
    setPhase({ kind: 'finishing', session, reason, problem: null });
    const logger = retry
      ? await Logger.open({ ...loggerOptions(session.participant, session.start), live: false })
      : session.logger;
    const sent = await logger.finish();
    if (!sent) {
      setPhase({
        kind: 'finishing',
        session,
        reason,
        problem:
          'Some of your work has not reached the server yet. Check your internet connection and try again. Please keep this tab open until then.',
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
      setPhase({ kind: 'finishing', session, reason, problem: errorMessage(error) });
      return;
    }
    // What the thank-you page tells them: the next session, and the code to come back with.
    const progress = await api('/participants/me', {
      token: session.participant.token,
      schema: ProgressResponse,
    }).catch(() => null);
    saveFinished({
      studyId,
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
    router.replace(`/study/${studyId}/done`);
  };

  if (!participant) {
    return (
      <Frame>
        <StateCard
          icon="key"
          title="Join the study first"
          actions={
            <>
              <Link className="button primary" href="/join?with=personal">
                I have a personal code <Icon name="arrow-right" />
              </Link>
              <Link className="button" href="/join">
                Enter a study code
              </Link>
            </>
          }
        >
          <p>
            This browser has not joined this study, or has forgotten you after your last session.
          </p>
        </StateCard>
      </Frame>
    );
  }

  switch (phase.kind) {
    case 'loading':
      return (
        <Frame>
          <Loading>Starting your session…</Loading>
        </Frame>
      );
    case 'locked':
      return (
        <Frame>
          <StateCard icon="copy" tone="accent" title="Open in another tab">
            <p>
              This session is already open in another tab or window. Please continue there, or close
              it and reload this page.
            </p>
          </StateCard>
        </Frame>
      );
    case 'error':
      return (
        <Frame>
          <StateCard
            icon="alert"
            tone="bad"
            title="The session could not start"
            actions={
              phase.rejoin ? (
                <Link className="button primary" href="/join?with=personal">
                  Join again
                </Link>
              ) : phase.back ? (
                <Link className="button primary" href={`/study/${studyId}`}>
                  <Icon name="arrow-left" /> Your sessions
                </Link>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    window.location.reload();
                  }}
                >
                  <Icon name="refresh" /> Try again
                </button>
              )
            }
          >
            <p role="alert">{phase.message}</p>
          </StateCard>
        </Frame>
      );
    case 'ready':
      return (
        <Workspace
          session={phase.session}
          onFinish={(reason) => {
            void complete(phase.session, reason, false);
          }}
        />
      );
    case 'finishing':
      return (
        <Frame>
          {phase.problem ? (
            <StateCard
              icon="cloud-off"
              tone="accent"
              title="Finishing"
              actions={
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    void complete(phase.session, phase.reason, true);
                  }}
                >
                  <Icon name="refresh" /> Try again
                </button>
              }
            >
              <Alert tone="error">{phase.problem}</Alert>
            </StateCard>
          ) : (
            <StateCard icon="cloud" title="Finishing">
              <p className="saving" role="status">
                <Spinner /> Saving your work…
              </p>
            </StateCard>
          )}
        </Frame>
      );
  }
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
