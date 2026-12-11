'use client';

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
import { browserWorkStore } from '../../lib/study/work';
import { Workspace } from './workspace';

type Phase =
  | { kind: 'loading' }
  | { kind: 'locked' }
  | { kind: 'error'; message: string; rejoin: boolean }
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
        if (rejoin) clearParticipant();
        setPhase({ kind: 'error', message: errorMessage(error), rejoin });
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
    browserWorkStore.clear(session.start.session.id);
    clearParticipant();
    forgetSession();
    disposeSharedRunner();
    router.replace(
      `/study/${studyId}/done?code=${encodeURIComponent(session.start.participantCode)}`,
    );
  };

  if (!participant) {
    return (
      <main>
        <h1>Join the study first</h1>
        <p>This browser has not joined this study. Enter the study code from your teacher.</p>
        <Link className="button primary" href="/join">
          Enter a study code
        </Link>
      </main>
    );
  }

  switch (phase.kind) {
    case 'loading':
      return (
        <main>
          <p role="status">Starting your session…</p>
        </main>
      );
    case 'locked':
      return (
        <main>
          <h1>Open in another tab</h1>
          <p>
            This session is already open in another tab or window. Please continue there, or close
            it and reload this page.
          </p>
        </main>
      );
    case 'error':
      return (
        <main>
          <h1>The session could not start</h1>
          <p role="alert">{phase.message}</p>
          {phase.rejoin ? (
            <Link className="button primary" href="/join">
              Join again
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                window.location.reload();
              }}
            >
              Try again
            </button>
          )}
        </main>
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
        <main>
          <h1>Finishing</h1>
          {phase.problem ? (
            <>
              <p role="alert">{phase.problem}</p>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  void complete(phase.session, phase.reason, true);
                }}
              >
                Try again
              </button>
            </>
          ) : (
            <p role="status">Saving your work…</p>
          )}
        </main>
      );
  }
}
