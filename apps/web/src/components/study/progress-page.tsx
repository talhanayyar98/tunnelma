'use client';

import type { ProgressResponse, ScheduledSessionState } from '@tunnelma/shared';
import { ProgressResponse as ProgressSchema } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { readableDateTime } from '../../lib/dates';
import { clearParticipant, loadParticipant } from '../../lib/participant';
import { QuestionnaireRunner } from '../questionnaire/questionnaire-runner';
import { WithdrawButton } from './withdraw-button';
import { Alert } from '../ui/alert';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { PublicPage } from '../ui/site-header';
import { Loading } from '../ui/spinner';
import { StateCard } from '../ui/state-card';
import { JOIN_STEPS, Stepper } from '../ui/stepper';

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; rejoin: boolean }
  | { kind: 'ready'; progress: ProgressResponse };

const STATE: Record<ScheduledSessionState, { icon: IconName; text: string }> = {
  done: { icon: 'check-circle', text: 'Done' },
  active: { icon: 'play', text: 'Started' },
  open: { icon: 'arrow-right', text: 'Open now' },
  waiting: { icon: 'clock', text: 'Not open yet' },
  later: { icon: 'lock', text: 'After the session before it' },
};

/** Where the participant is in the study: the sessions done, and the next one. */
export default function ProgressPage({ studyId }: { studyId: string }): ReactNode {
  const router = useRouter();
  const [participant] = useState(() => loadParticipant(studyId));
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  // Counts reloads: after the questionnaires, the progress is loaded again.
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    if (!participant) return;
    const abort = new AbortController();
    api('/participants/me', {
      token: participant.token,
      schema: ProgressSchema,
      signal: abort.signal,
    }).then(
      (progress) => {
        setLoad({ kind: 'ready', progress });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        // The server does not know this token (any more): joining again is the way back.
        const rejoin = error instanceof ApiRequestError && error.status === 401;
        if (rejoin) clearParticipant();
        setLoad({ kind: 'error', message: errorMessage(error), rejoin });
      },
    );
    return () => {
      abort.abort();
    };
  }, [participant, loads]);

  if (!participant) return <NotJoined />;
  if (load.kind === 'loading') {
    return (
      <PublicPage size="narrow">
        <Loading>Loading your sessions…</Loading>
      </PublicPage>
    );
  }
  if (load.kind === 'error') {
    return load.rejoin ? (
      <NotJoined />
    ) : (
      <PublicPage size="narrow">
        <StateCard
          icon="alert"
          tone="bad"
          title="Your sessions could not be loaded"
          actions={
            <button
              type="button"
              className="primary"
              onClick={() => {
                window.location.reload();
              }}
            >
              <Icon name="refresh" /> Try again
            </button>
          }
        >
          <p role="alert">{load.message}</p>
        </StateCard>
      </PublicPage>
    );
  }

  const { progress } = load;
  const { sessions, pending } = progress;
  if (pending) {
    return (
      <PublicPage size="narrow">
        <QuestionnaireRunner
          forms={pending.questionnaires}
          sessionId={pending.sessionId}
          token={participant.token}
          context={
            sessions.length > 1
              ? `After session ${String(pending.sessionIndex)}`
              : 'After the session'
          }
          onDone={() => {
            setLoad({ kind: 'loading' });
            setLoads((n) => n + 1);
          }}
        />
      </PublicPage>
    );
  }
  const next = sessions.find((s) => s.state !== 'done' && s.state !== 'later');
  const closed = progress.study.status !== 'active';
  const many = sessions.length > 1;

  return (
    <PublicPage size="narrow">
      <Stepper steps={JOIN_STEPS} current={next ? 2 : JOIN_STEPS.length} />
      <div className="card progress-card">
        <p className="eyebrow">{progress.study.title}</p>
        <h1>
          {next
            ? many
              ? `Session ${String(next.index)} of ${String(sessions.length)}`
              : 'Your session'
            : 'All done, thank you!'}
        </h1>
        {many && (
          <ol className="session-steps" aria-label="Sessions">
            {sessions.map((s) => (
              <li key={s.index} data-state={s.state}>
                <span className="session-badge" aria-hidden="true">
                  {s.state === 'done' ? <Icon name="check" size={16} /> : s.index}
                </span>
                <span className="session-name">
                  <strong>{s.title}</strong>
                  <span className="muted small">
                    {s.tasks} {s.tasks === 1 ? 'task' : 'tasks'}
                  </span>
                </span>
                <span className="session-state">
                  <Icon name={STATE[s.state].icon} size={14} />{' '}
                  {s.state === 'waiting' && s.opensAt
                    ? `Opens ${readableDateTime(s.opensAt)}`
                    : STATE[s.state].text}
                </span>
              </li>
            ))}
          </ol>
        )}

        {closed && next && (
          <Alert tone="warning">
            The study is not open at the moment, so sessions can’t start. Please ask the research
            team.
          </Alert>
        )}
        {next && !closed && next.state === 'waiting' && (
          <p className="lead">
            {next.title} opens {next.opensAt ? readableDateTime(next.opensAt) : 'later'}. Come back
            then, with your personal code if this browser has forgotten you.
          </p>
        )}
        {next && !closed && (next.state === 'open' || next.state === 'active') && (
          <>
            <p className="lead">
              {next.state === 'active'
                ? 'You started this session already. Continue where you left off.'
                : `${next.title}: ${String(next.tasks)} ${next.tasks === 1 ? 'task' : 'tasks'}. Take your time; your work is saved as you go.`}
            </p>
            <button
              type="button"
              className="primary large block"
              onClick={() => {
                router.push(`/study/${studyId}/session`);
              }}
            >
              {next.state === 'active' ? 'Continue' : 'Start'}
              {many ? ` session ${String(next.index)}` : ' the session'}
              <Icon name="arrow-right" />
            </button>
          </>
        )}
        {!next && (
          <p className="lead">
            You have done every session of this study. Thank you for taking part.
          </p>
        )}

        <footer className="progress-foot">
          <span className="muted small">
            You take part as <strong>{progress.participantCode}</strong>
            {progress.isTest && ' (test participant)'}
          </span>
          {participant.personalCode && (
            <span className="muted small">
              Personal code <code className="personal-code">{participant.personalCode}</code>{' '}
              <CopyButton text={participant.personalCode} description="Copy your personal code" />
            </span>
          )}
          {participant.personalCode && (
            <button
              type="button"
              className="link-button small"
              onClick={() => {
                clearParticipant();
                router.push('/join');
              }}
            >
              Not you, or a shared computer? Leave this computer
            </button>
          )}
          <WithdrawButton
            token={participant.token}
            onWithdrawn={() => {
              clearParticipant();
              router.replace(`/study/${studyId}/withdrawn`);
            }}
          />
        </footer>
      </div>
    </PublicPage>
  );
}

function NotJoined(): ReactNode {
  return (
    <PublicPage size="narrow">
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
          This browser has not joined this study, or has forgotten you after your last session. Come
          back with your personal code, or join with the study code from your teacher.
        </p>
      </StateCard>
    </PublicPage>
  );
}
