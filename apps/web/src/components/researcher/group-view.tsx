'use client';

import type { EventType, GroupEventsResponse, MemberSummary, StoredEvent } from '@tunnelma/shared';
import { sessionRef } from '@tunnelma/shared';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { percent } from '../../lib/quality';
import { clock, duration } from '../timeline/draw';
import { groupLanes, groupTime, summarize } from '../timeline/lanes';
import { GroupLegend, Timeline } from '../timeline/timeline';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Loading } from '../ui/spinner';
import { formedBy, groupLength, MemberName } from './group-list';
import { SessionStatus } from './session-list';
import { sessionHref, useStudy } from './study/study-frame';

/**
 * One group of the study whose pages these are: what each member did, the shared timeline with a
 * lane per member, the chat and every event. `code` is the group as its link names it, such as
 * G001. Times count from when the group formed.
 */
export function GroupView({ code }: { code: string }): ReactNode {
  const { study } = useStudy();
  const [data, setData] = useState<GroupEventsResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [type, setType] = useState<EventType | 'all'>('all');

  useEffect(() => {
    const abort = new AbortController();
    // Our own API's answer; the events were checked against the schema when they arrived.
    api(`/studies/${study.id}/groups/${code}`, { signal: abort.signal }).then(
      (body) => {
        setData(body as GroupEventsResponse);
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setProblem(errorMessage(error));
      },
    );
    return () => {
      abort.abort();
    };
  }, [study.id, code]);

  const lanes = useMemo(() => (data ? groupLanes(data.group, data.events) : null), [data]);
  const timeOf = useMemo(() => (data ? groupTime(data.group) : null), [data]);
  if (problem) return <Alert tone="error">{problem}</Alert>;
  if (!data || !lanes || !timeOf) return <Loading>Loading the group…</Loading>;
  const { group, summary, events } = data;
  const memberOf = new Map(group.members.map((m) => [m.participantId, m]));
  const summaryOf = new Map(summary.map((s) => [s.participantId, s]));
  const chat = events.filter((e) => e.type === 'chat.message');
  const types = [...new Set(events.map((e) => e.type))].sort();
  const shown = (type === 'all' ? events : events.filter((e) => e.type === type))
    .map((e) => ({ e, t: timeOf(e) }))
    .sort((a, b) => a.t - b.t);
  const withdrawn = group.members.filter((m) => m.withdrawn).length;

  return (
    <>
      <div className="title-row">
        <h2>Group {group.code}</h2>
        {group.status === 'active' ? (
          <span className="pill" data-tone="ok" data-live="true">
            active
          </span>
        ) : (
          <span className="pill">ended</span>
        )}
        {group.synthetic && <span className="tag">synthetic</span>}
      </div>
      <p className="session-meta">
        Session {group.sessionIndex} · {group.conditionName} · formed{' '}
        {new Date(group.formedAt).toLocaleString()} from the {formedBy(group)} ·{' '}
        {duration(groupLength(group))} · {group.tasksSolved}
        {group.tasks > 0 && ` of ${String(group.tasks)}`} tasks solved
      </p>
      {withdrawn > 0 && (
        <Alert tone="info">
          {withdrawn === 1 ? 'One member' : `${String(withdrawn)} members`} withdrew: their events
          are left out, and the shares below count only the others.
        </Alert>
      )}

      <section className="table-card group-section" aria-labelledby="members-title">
        <div className="events-head">
          <h2 id="members-title">Members</h2>
        </div>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Member</th>
                <th>Session</th>
                <th className="num">Typed</th>
                <th className="num">Deleted</th>
                <th className="num">Runs</th>
                <th className="num">Failed runs</th>
                <th className="num">Chat messages</th>
                <th className="num">Driver</th>
                <th className="num">Prompts seen</th>
              </tr>
            </thead>
            <tbody>
              {group.members.map((m) => {
                const s = summaryOf.get(m.participantId);
                return (
                  <tr key={m.participantId}>
                    <td>
                      <MemberName member={m} />
                    </td>
                    <td className="nowrap">
                      {m.withdrawn ? (
                        <span className="muted">left out</span>
                      ) : (
                        <>
                          <Link href={sessionHref(study, m)}>{sessionRef(m)}</Link>{' '}
                          <SessionStatus
                            session={{ status: m.sessionStatus, endReason: m.endReason }}
                          />
                        </>
                      )}
                    </td>
                    <SummaryCells summary={s} />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted table-note">
          Typed and deleted count characters of the shared code; the shares are of the group’s
          total. A failed run is one that raised an error or did not pass every test.
        </p>
      </section>

      {events.length === 0 ? (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="inbox" size={26} />
          </span>
          <h2>No events yet</h2>
        </div>
      ) : (
        <Timeline data={lanes} legend={<GroupLegend />} />
      )}

      {chat.length > 0 && (
        <section className="table-card group-section" aria-labelledby="chat-title">
          <div className="events-head">
            <h2 id="chat-title">Chat</h2>
          </div>
          <ol className="transcript">
            {chat.map((e) => {
              const member = memberOf.get(e.participantId);
              return (
                <li key={e.eventId}>
                  <code>{clock(timeOf(e), 10_000)}</code>
                  {member && <MemberName member={member} />}
                  <span>{summarize(e)}</span>
                </li>
              );
            })}
          </ol>
        </section>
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
                <th>Member</th>
                <th>Type</th>
                <th>What</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ e, t }) => (
                <EventRow key={e.eventId} event={e} t={t} label={memberOf.get(e.participantId)} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function SummaryCells({ summary: s }: { summary: MemberSummary | undefined }): ReactNode {
  if (!s) {
    return (
      <td className="muted" colSpan={7}>
        –
      </td>
    );
  }
  return (
    <>
      <td className="num">
        {s.charsTyped.toLocaleString('en')} <span className="muted">{percent(s.shares.typed)}</span>
      </td>
      <td className="num">
        {s.charsDeleted.toLocaleString('en')}{' '}
        <span className="muted">{percent(s.shares.deleted)}</span>
      </td>
      <td className="num">
        {s.runs} <span className="muted">{percent(s.shares.runs)}</span>
      </td>
      <td className="num">{s.failedRuns}</td>
      <td className="num">
        {s.chatMessages} <span className="muted">{percent(s.shares.chatMessages)}</span>
      </td>
      <td className="num nowrap">
        {s.shares.driver === null ? '–' : `${s.driverMinutes.toFixed(1)} min`}
      </td>
      <td className="num">{s.promptsShown}</td>
    </>
  );
}

function EventRow({
  event,
  t,
  label,
}: {
  event: StoredEvent;
  t: number;
  label: { label: string } | undefined;
}): ReactNode {
  return (
    <tr>
      <td>
        <code>{clock(t, 10_000)}</code>
      </td>
      <td>
        <span className="member-name" data-colour={label?.label.toLowerCase()}>
          <span className="member-dot" aria-hidden="true" />
          {label?.label ?? '?'}
        </span>
      </td>
      <td>
        <code className="code-chip">{event.type}</code>
      </td>
      <td>{summarize(event)}</td>
    </tr>
  );
}
