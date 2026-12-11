'use client';

import type { EventType, SessionEventsResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { clock, duration } from '../timeline/draw';
import { summarize, timelineOf } from '../timeline/lanes';
import { Timeline } from '../timeline/timeline';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Loading } from '../ui/spinner';
import { SessionStatus, sessionLength } from './session-list';

/** One session: its timeline and every event. */
export function SessionView({ id }: { id: string }): ReactNode {
  const [data, setData] = useState<SessionEventsResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [type, setType] = useState<EventType | 'all'>('all');

  useEffect(() => {
    const abort = new AbortController();
    // Our own API's answer; the events were checked against the schema when they arrived.
    api(`/sessions/${id}/events`, { signal: abort.signal }).then(
      (body) => {
        setData(body as SessionEventsResponse);
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setProblem(errorMessage(error));
      },
    );
    return () => {
      abort.abort();
    };
  }, [id]);

  const timeline = useMemo(() => (data ? timelineOf(data.events) : null), [data]);
  if (problem) return <Alert tone="error">{problem}</Alert>;
  if (!data || !timeline) return <Loading>Loading the session…</Loading>;
  const { session, events } = data;
  const types = [...new Set(events.map((e) => e.type))].sort();
  const shown = type === 'all' ? events : events.filter((e) => e.type === type);

  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/researcher">Studies</Link>
          </li>
          <li>
            <Link href={`/researcher/studies/${session.studyId}/sessions`}>Sessions</Link>
          </li>
          <li aria-current="page">{session.participantCode}</li>
        </ol>
      </nav>
      <div className="title-row">
        <h1>
          {session.participantCode}, session {session.index}
        </h1>
        <SessionStatus session={session} />
        {session.synthetic && <span className="tag">synthetic</span>}
      </div>
      <p className="session-meta">
        Started {new Date(session.startedAt).toLocaleString()} · {duration(sessionLength(session))}{' '}
        · {session.status === 'active' ? 'active' : `ended (${session.endReason ?? '?'})`} ·{' '}
        {count(session.tasksSolved, 'task')} solved · {count(session.checkinsAnswered, 'check-in')}{' '}
        answered · {session.client.browser}, {session.client.os}, {session.client.viewportWidth}×
        {session.client.viewportHeight}
      </p>
      {events.length === 0 ? (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="inbox" size={26} />
          </span>
          <h2>No events yet</h2>
        </div>
      ) : (
        <Timeline data={timeline} />
      )}
      <section className="table-card" aria-labelledby="events-title">
        <div className="events-head">
          <h2 id="events-title">Events</h2>
          <label>
            Show
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value as EventType | 'all');
              }}
            >
              <option value="all">all {events.length} events</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="event-list">
          <table className="data">
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>What</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.eventId}>
                  <td>
                    <code>{clock(e.clientMono, 10_000)}</code>
                  </td>
                  <td>
                    <code className="code-chip">{e.type}</code>
                  </td>
                  <td>{summarize(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function count(n: number, noun: string): string {
  return `${String(n)} ${noun}${n === 1 ? '' : 's'}`;
}
