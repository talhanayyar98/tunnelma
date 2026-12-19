'use client';

import type { ProgressResponse, ScheduledSessionState } from '@tunnelma/shared';
import { ProgressResponse as ProgressSchema } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { LanguageProvider, useDocumentTitle, useT } from '../../i18n/context';
import { browserLanguage, dateTime, errorText } from '../../i18n/language';
import { api, ApiRequestError } from '../../lib/api';
import type { StoredParticipant } from '../../lib/participant';
import { clearParticipant, loadParticipant, withdrawnPath } from '../../lib/participant';
import { QuestionnaireRunner } from '../questionnaire/questionnaire-runner';
import { WithdrawButton } from './withdraw-button';
import { Alert } from '../ui/alert';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { PublicPage } from '../ui/site-header';
import { Loading } from '../ui/spinner';
import { StateCard } from '../ui/state-card';
import { JOIN_STEP_COUNT, JoinStepper } from '../ui/stepper';

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown; rejoin: boolean }
  | { kind: 'ready'; progress: ProgressResponse };

const STATE_ICON: Record<ScheduledSessionState, IconName> = {
  done: 'check-circle',
  active: 'play',
  open: 'arrow-right',
  waiting: 'clock',
  later: 'lock',
};

/**
 * Where the participant is in the study: the sessions done, and the next one. In the study's
 * language, which this browser kept when the participant joined.
 */
export default function ProgressPage({ study }: { study: string }): ReactNode {
  const [participant] = useState(() => loadParticipant(study));
  return (
    <LanguageProvider language={participant?.language ?? browserLanguage()}>
      {participant ? <Progress study={study} participant={participant} /> : <NotJoined />}
    </LanguageProvider>
  );
}

function Progress({
  study,
  participant,
}: {
  study: string;
  participant: StoredParticipant;
}): ReactNode {
  const t = useT();
  useDocumentTitle('sessions');
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  // Counts reloads: after the questionnaires, the progress is loaded again.
  const [loads, setLoads] = useState(0);

  useEffect(() => {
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
        setLoad({ kind: 'error', error, rejoin });
      },
    );
    return () => {
      abort.abort();
    };
  }, [participant, loads]);

  if (load.kind === 'loading') {
    return (
      <PublicPage size="narrow">
        <Loading>{t.progress.loading}</Loading>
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
          title={t.progress.loadFailed}
          actions={
            <button
              type="button"
              className="primary"
              onClick={() => {
                window.location.reload();
              }}
            >
              <Icon name="refresh" /> {t.common.tryAgain}
            </button>
          }
        >
          <p role="alert">{errorText(load.error, t)}</p>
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
          context={t.study.after(sessions.length > 1 ? pending.sessionIndex : null)}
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
      <JoinStepper current={next ? 2 : JOIN_STEP_COUNT} />
      <div className="card progress-card">
        <p className="eyebrow">{progress.study.title}</p>
        <h1>
          {next
            ? many
              ? t.progress.sessionOf(next.index, sessions.length)
              : t.progress.yourSession
            : t.progress.allDone}
        </h1>
        {many && (
          <ol className="session-steps" aria-label={t.progress.sessions}>
            {sessions.map((s) => (
              <li key={s.index} data-state={s.state}>
                <span className="session-badge" aria-hidden="true">
                  {s.state === 'done' ? <Icon name="check" size={16} /> : s.index}
                </span>
                <span className="session-name">
                  <strong>{s.title}</strong>
                  <span className="muted small">{t.progress.tasks(s.tasks)}</span>
                </span>
                <span className="session-state">
                  <Icon name={STATE_ICON[s.state]} size={14} />{' '}
                  {s.state === 'waiting' && s.opensAt
                    ? t.progress.opens(dateTime(s.opensAt, t))
                    : t.progress.state[s.state]}
                </span>
              </li>
            ))}
          </ol>
        )}

        {closed && next && <Alert tone="warning">{t.progress.closed}</Alert>}
        {next && !closed && next.state === 'waiting' && (
          <p className="lead">
            {t.progress.waiting(next.title, next.opensAt ? dateTime(next.opensAt, t) : null)}
          </p>
        )}
        {next && !closed && (next.state === 'open' || next.state === 'active') && (
          <>
            <p className="lead">
              {next.state === 'active'
                ? t.progress.active
                : t.progress.open(next.title, next.tasks)}
            </p>
            <button
              type="button"
              className="primary large block"
              onClick={() => {
                router.push(`/study/${study}/session`);
              }}
            >
              {t.progress.start(next.state === 'active', many ? next.index : null)}
              <Icon name="arrow-right" />
            </button>
          </>
        )}
        {!next && <p className="lead">{t.progress.everySession}</p>}

        <footer className="progress-foot">
          <span className="muted small">
            {t.progress.takePartAs} <strong>{progress.participantCode}</strong>
            {progress.isTest && ` ${t.progress.testParticipant}`}
          </span>
          {participant.personalCode && (
            <span className="muted small">
              {t.progress.personalCode}{' '}
              <code className="personal-code">{participant.personalCode}</code>{' '}
              <CopyButton text={participant.personalCode} description={t.progress.copyPersonal} />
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
              {t.progress.leaveComputer}
            </button>
          )}
          <WithdrawButton
            token={participant.token}
            onWithdrawn={() => {
              clearParticipant();
              router.replace(withdrawnPath(study, participant.language));
            }}
          />
        </footer>
      </div>
    </PublicPage>
  );
}

function NotJoined(): ReactNode {
  const t = useT();
  useDocumentTitle('sessions');
  return (
    <PublicPage size="narrow">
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
        <p>{t.progress.notJoinedText}</p>
      </StateCard>
    </PublicPage>
  );
}
