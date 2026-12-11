'use client';

import type { SessionListItem } from '@tunnelma/shared';
import { SessionListResponse, StudyResponse } from '@tunnelma/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { errorMessage } from '../../lib/api';
import { useApi } from '../../lib/use-api';
import { duration } from '../timeline/draw';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { TableSkeleton } from './study-list';

export function sessionLength(
  s: Pick<SessionListItem, 'startedAt' | 'endedAt' | 'lastSeenAt'>,
): number {
  return Date.parse(s.endedAt ?? s.lastSeenAt) - Date.parse(s.startedAt);
}

/** "active", or how the session ended. */
export function SessionStatus({
  session,
}: {
  session: Pick<SessionListItem, 'status' | 'endReason'>;
}): ReactNode {
  if (session.status === 'active') {
    return (
      <span className="pill" data-tone="ok" data-live="true">
        active
      </span>
    );
  }
  const tone = session.endReason === 'finished' ? 'info' : undefined;
  return (
    <span className="pill" data-tone={tone}>
      ended ({session.endReason ?? '?'})
    </span>
  );
}

export function SessionList({ studyId }: { studyId: string }): ReactNode {
  const study = useApi(`/studies/${studyId}`, StudyResponse);
  const { data, error } = useApi(`/studies/${studyId}/sessions`, SessionListResponse);
  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/researcher">Studies</Link>
          </li>
          <li>
            <Link href={`/researcher/studies/${studyId}`}>
              {study.data?.study.title ?? 'Study'}
            </Link>
          </li>
          <li aria-current="page">Sessions</li>
        </ol>
      </nav>
      <div className="title-row">
        <h1>Sessions</h1>
        {data && <span className="pill">{data.sessions.length.toLocaleString('en')}</span>}
      </div>
      {error !== undefined && <Alert tone="error">{errorMessage(error)}</Alert>}
      {!data && error === undefined && <TableSkeleton />}
      {data?.sessions.length === 0 && (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="inbox" size={26} />
          </span>
          <h2>No sessions yet</h2>
          <p>Sessions appear here as soon as participants join with the study’s code.</p>
        </div>
      )}
      {data && data.sessions.length > 0 && (
        <div className="table-card">
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Participant</th>
                  <th>Started</th>
                  <th>Length</th>
                  <th>Status</th>
                  <th className="num">Tasks solved</th>
                  <th className="num">Check-ins answered</th>
                  <th className="num">Events</th>
                  <th>Browser</th>
                </tr>
              </thead>
              <tbody>
                {data.sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/researcher/sessions/${s.id}`}>{s.participantCode}</Link>
                      {s.synthetic && <span className="tag">synthetic</span>}
                    </td>
                    <td className="muted nowrap">{new Date(s.startedAt).toLocaleString()}</td>
                    <td className="nowrap">{duration(sessionLength(s))}</td>
                    <td>
                      <SessionStatus session={s} />
                    </td>
                    <td className="num">
                      <span className="meter">
                        {s.tasks.length > 0 && (
                          <span className="meter-bar" aria-hidden="true">
                            <i
                              style={{
                                width: `${String((s.tasksSolved / s.tasks.length) * 100)}%`,
                              }}
                            />
                          </span>
                        )}
                        <span>
                          {s.tasksSolved}
                          {s.tasks.length > 0 && ` of ${String(s.tasks.length)}`}
                        </span>
                      </span>
                    </td>
                    <td className="num">{s.checkinsAnswered}</td>
                    <td className="num">{s.events.toLocaleString('en')}</td>
                    <td className="muted">
                      {s.client.browser}, {s.client.os}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
