'use client';

import type { EventType, SessionEventsResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { clock, duration } from '../timeline/draw';
import { summarize, timelineOf } from '../timeline/lanes';
import { Timeline } from '../timeline/timeline';
import { sessionLength } from './session-list';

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
  if (problem) return <p role="alert">{problem}</p>;
  if (!data || !timeline) return <p role="status">Loading…</p>;
  const { session, events } = data;
  const types = [...new Set(events.map((e) => e.type))].sort();
  const shown = type === 'all' ? events : events.filter((e) => e.type === type);

  return (
    <>
      <p className="muted">
        <Link href={`/researcher/studies/${session.studyId}/sessions`}>Sessions</Link>
      </p>
      <div className="title-row">
        <h1>
          {session.participantCode}, session {session.index}
        </h1>
        {session.synthetic && <span className="tag">synthetic</span>}
      </div>
      <p className="muted">
        Started {new Date(session.startedAt).toLocaleString()} · {duration(sessionLength(session))}{' '}
        · {session.status === 'active' ? 'active' : `ended (${session.endReason ?? '?'})`} ·{' '}
        {count(session.tasksSolved, 'task')} solved · {count(session.checkinsAnswered, 'check-in')}{' '}
        answered · {session.client.browser}, {session.client.os}, {session.client.viewportWidth}×
        {session.client.viewportHeight}
      </p>
      {events.length === 0 ? <p>No events yet.</p> : <Timeline data={timeline} />}
      <h2>Events</h2>
      <label className="inline">
        Show{' '}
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
                <td>{e.type}</td>
                <td>{summarize(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function count(n: number, noun: string): string {
  return `${String(n)} ${noun}${n === 1 ? '' : 's'}`;
}
