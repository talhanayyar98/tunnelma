'use client';

import type { EventType, SessionEventsResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { percent, qualityOf } from '../../lib/quality';
import { clock, duration } from '../timeline/draw';
import { sessionLanes, timelineOf } from '../timeline/lanes';
import { SessionLegend, Timeline } from '../timeline/timeline';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Loading } from '../ui/spinner';
import { EventWhat } from './llm-call';
import { SessionStatus, sessionLength } from './session-list';
import { QualityFlags } from './study/quality-panel';
import { groupHref, useStudy } from './study/study-frame';

/**
 * One session of the study whose pages these are: its timeline and every event. `name` is the
 * session as its link names it, such as P001-1.
 */
export function SessionView({ name }: { name: string }): ReactNode {
  const { study } = useStudy();
  const [data, setData] = useState<SessionEventsResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [type, setType] = useState<EventType | 'all'>('all');

  useEffect(() => {
    const abort = new AbortController();
    // Our own API's answer; the events were checked against the schema when they arrived.
    api(`/studies/${study.id}/sessions/${name}/events`, { signal: abort.signal }).then(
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
  }, [study.id, name]);

  const timeline = useMemo(() => (data ? sessionLanes(timelineOf(data.events)) : null), [data]);
  const quality = useMemo(() => (data ? qualityOf(data.session, data.events) : null), [data]);
  if (problem) return <Alert tone="error">{problem}</Alert>;
  if (!data || !timeline || !quality) return <Loading>Loading the session…</Loading>;
  const { session, events } = data;
  const types = [...new Set(events.map((e) => e.type))].sort();
  const shown = type === 'all' ? events : events.filter((e) => e.type === type);

  return (
    <>
      <div className="title-row">
        <h2>
          {session.participantCode}, session {session.index}
          {session.attempt > 1 && `, attempt ${String(session.attempt)}`}
        </h2>
        <SessionStatus session={session} />
        {session.synthetic && <span className="tag">synthetic</span>}
        {session.groupCode && (
          <Link className="pill" href={groupHref(study, session.groupCode)}>
            <Icon name="users" size={14} /> Group {session.groupCode}
          </Link>
        )}
      </div>
      <p className="session-meta">
        Started {new Date(session.startedAt).toLocaleString()} · {duration(sessionLength(session))}{' '}
        · {session.status === 'active' ? 'active' : `ended (${session.endReason ?? '?'})`} ·{' '}
        {count(session.tasksSolved, 'task')} solved · {count(session.checkinsAnswered, 'check-in')}{' '}
        answered · {session.client.browser}, {session.client.os}, {session.client.viewportWidth}×
        {session.client.viewportHeight}
      </p>
      <section className="session-quality" aria-label="Data quality">
        <dl>
          <div>
            <dt>Events arrived</dt>
            <dd>
              {quality.expected === null
                ? String(quality.received)
                : `${String(quality.received)} of ${String(quality.expected)} (${percent(quality.coverage)})`}
            </dd>
          </div>
          <div>
            <dt>Refused</dt>
            <dd>{quality.rejected}</dd>
          </div>
          <div>
            <dt>Page loads</dt>
            <dd>{quality.pageLoads}</dd>
          </div>
          <div>
            <dt>Longest silence</dt>
            <dd>{duration(quality.longestSilenceMs)}</dd>
          </div>
          <div>
            <dt>Clock offset</dt>
            <dd>
              {quality.clockOffsetMs === null
                ? '–'
                : `${String(quality.clockOffsetMs)} ± ${String(quality.clockSpreadMs ?? 0)} ms`}
            </dd>
          </div>
          {quality.signals.face && (
            <div>
              <dt>Webcam windows</dt>
              <dd>
                {quality.signals.face.windows} ({percent(quality.signals.face.coverage)} of the task
                time, face in {percent(quality.signals.face.faceShare)})
              </dd>
            </div>
          )}
          {quality.signals.mouse && (
            <div>
              <dt>Mouse windows</dt>
              <dd>
                {quality.signals.mouse.windows} ({percent(quality.signals.mouse.coverage)} of the
                task time)
              </dd>
            </div>
          )}
        </dl>
        <QualityFlags flags={quality.flags} />
      </section>
      {events.length === 0 ? (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="inbox" size={26} />
          </span>
          <h2>No events yet</h2>
        </div>
      ) : (
        <Timeline
          data={timeline}
          legend={
            <SessionLegend
              group={session.groupId !== null}
              estimates={timeline.lanes.some((lane) => lane.id === 'estimates')}
            />
          }
        />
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
        {/* Scrolls on its own, so the keyboard can reach it. */}
        <div className="event-list" role="region" aria-label="Events" tabIndex={0}>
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
                  <td>
                    <EventWhat event={e} />
                  </td>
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
