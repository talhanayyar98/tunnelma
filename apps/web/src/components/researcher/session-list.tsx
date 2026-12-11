'use client';

import type { SessionListItem } from '@tunnelma/shared';
import { SessionListResponse, StudyResponse } from '@tunnelma/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { errorMessage } from '../../lib/api';
import { useApi } from '../../lib/use-api';
import { duration } from '../timeline/draw';

export function sessionLength(
  s: Pick<SessionListItem, 'startedAt' | 'endedAt' | 'lastSeenAt'>,
): number {
  return Date.parse(s.endedAt ?? s.lastSeenAt) - Date.parse(s.startedAt);
}

export function SessionList({ studyId }: { studyId: string }): ReactNode {
  const study = useApi(`/studies/${studyId}`, StudyResponse);
  const { data, error } = useApi(`/studies/${studyId}/sessions`, SessionListResponse);
  const tasks = study.data?.study.taskIds.length ?? 0;
  return (
    <>
      <p className="muted">
        <Link href={`/researcher/studies/${studyId}`}>{study.data?.study.title ?? 'Study'}</Link>
      </p>
      <h1>Sessions</h1>
      {error !== undefined && <p role="alert">{errorMessage(error)}</p>}
      {data?.sessions.length === 0 && <p className="muted">No sessions yet.</p>}
      {data && data.sessions.length > 0 && (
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
                <td>{new Date(s.startedAt).toLocaleString()}</td>
                <td>{duration(sessionLength(s))}</td>
                <td>{s.status === 'active' ? 'active' : `ended (${s.endReason ?? '?'})`}</td>
                <td className="num">
                  {s.tasksSolved}
                  {tasks > 0 && ` of ${String(tasks)}`}
                </td>
                <td className="num">{s.checkinsAnswered}</td>
                <td className="num">{s.events.toLocaleString('en')}</td>
                <td>
                  {s.client.browser}, {s.client.os}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
