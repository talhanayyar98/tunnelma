'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { endedReason, GroupLive } from '../../lib/live/group-live';
import type { ActiveSession } from '../../lib/study/session';
import { Icon } from '../ui/icons';
import { SiteHeader } from '../ui/site-header';
import { Loading } from '../ui/spinner';
import { StateCard } from '../ui/state-card';
import { WaitingRoom } from './waiting-room';
import { Workspace } from './workspace';

interface Props {
  study: string;
  session: ActiveSession;
  onFinish: (reason: 'finished' | 'left') => void;
  onWithdrawn: () => Promise<void>;
}

/**
 * A session in a group condition: connects to the group, shows the waiting room until the group
 * forms, then the shared task view. A member who starts alone gets the usual task view.
 */
export function GroupSession({ study, session, onFinish, onWithdrawn }: Props): ReactNode {
  const t = useT();
  const [live] = useState(
    () =>
      new GroupLive({
        token: session.participant.token,
        sessionId: session.start.session.id,
        participantId: session.participant.participantId,
      }),
  );
  const state = useSyncExternalStore(live.subscribe, live.getState, live.getState);

  useEffect(() => {
    // From the moment the group exists, this member's events belong to it.
    const stop = live.listen({
      group: (group) => {
        session.logger.setGroup(group.id);
      },
    });
    live.start();
    return () => {
      stop();
      live.release();
    };
  }, [live, session]);

  const { phase } = state;
  switch (phase.kind) {
    case 'connecting':
      return (
        <Frame>
          <Loading>{t.group.connecting}</Loading>
        </Frame>
      );
    case 'waiting':
      return (
        <Frame>
          <WaitingRoom
            phase={phase}
            online={state.online}
            onAlone={() => {
              live.startAlone();
            }}
            onLeave={() => {
              session.logger.log('session.end', { reason: 'left' });
              onFinish('left');
            }}
          />
        </Frame>
      );
    case 'alone':
      return <Workspace session={session} onFinish={onFinish} onWithdrawn={onWithdrawn} />;
    case 'grouped':
      if (!state.synced) {
        return (
          <Frame>
            <Loading>{t.group.loadingShared}</Loading>
          </Frame>
        );
      }
      return (
        <Workspace
          session={session}
          live={live}
          group={phase.group}
          onFinish={onFinish}
          onWithdrawn={onWithdrawn}
        />
      );
    case 'ended':
      return (
        <Frame>
          <Ended study={study} code={phase.code} />
        </Frame>
      );
  }
}

function Ended({ study, code }: { study: string; code: number }): ReactNode {
  const t = useT();
  switch (endedReason(code)) {
    case 'session_ended':
      return (
        <StateCard
          icon="flag"
          title={t.group.endedTitle}
          actions={
            <Link className="button primary" href={`/study/${study}`}>
              <Icon name="arrow-left" /> {t.study.yourSessions}
            </Link>
          }
        >
          <p>{t.group.endedText}</p>
        </StateCard>
      );
    case 'other_tab':
      return (
        <StateCard icon="copy" tone="accent" title={t.study.lockedTitle}>
          <p>{t.group.otherTabText}</p>
        </StateCard>
      );
    case 'withdrawn':
      return (
        <StateCard icon="log-out" title={t.group.withdrawnTitle}>
          <p>{t.group.withdrawnText}</p>
        </StateCard>
      );
    case 'refused':
      return (
        <StateCard
          icon="alert"
          tone="bad"
          title={t.group.refusedTitle}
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
          <p>{t.group.refusedText(code)}</p>
        </StateCard>
      );
  }
}

/** The pages around the task view, as on the study page. */
function Frame({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="theme-focus focus-frame">
      <SiteHeader brandHref={null} />
      <main className="page">{children}</main>
    </div>
  );
}
