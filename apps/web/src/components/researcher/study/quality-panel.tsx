'use client';

import type { LiveSession, SessionQuality, SignalCoverage } from '@tunnelma/shared';
import { LiveResponse, QualityFlag, QualityResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../../lib/api';
import { FLAG_LABEL, percent } from '../../../lib/quality';
import { useApi } from '../../../lib/use-api';
import { duration } from '../../timeline/draw';
import { Alert } from '../../ui/alert';
import { Icon } from '../../ui/icons';
import { TableSkeleton } from '../study-list';
import { Section } from './form-parts';
import { groupHref, sessionHref, useStudy } from './study-frame';

/** How often the "active now" panel asks again, while the page is visible. */
const LIVE_POLL_MS = 10_000;

/** Sessions running now, and how complete and trustworthy each session's data is. */
export function StudyQuality(): ReactNode {
  const { study } = useStudy();
  const { data, error, reload, loading } = useApi(`/studies/${study.id}/quality`, QualityResponse);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const sessions = data?.sessions ?? [];
  const flagged = sessions.filter((s) => s.flags.length > 0);
  const shown = onlyFlagged ? flagged : sessions;
  const groupWork = sessions.some((s) => s.apartMs !== null);
  const lab = sessions.some((s) => s.signals.face !== null || s.signals.mouse !== null);

  return (
    <div className="editor-layout">
      <LivePanel studyId={study.id} />
      <Section
        icon="gauge"
        title="Data quality"
        hint={
          data
            ? `${String(sessions.length)} sessions, ${String(flagged.length)} flagged`
            : 'Per session: whether every event arrived, and how far to trust the times'
        }
        actions={
          <button type="button" className="ghost small" disabled={loading} onClick={reload}>
            <Icon name="refresh" size={16} /> Refresh
          </button>
        }
      >
        {error !== undefined && <Alert tone="error">{errorMessage(error)}</Alert>}
        {!data && error === undefined && <TableSkeleton />}
        {data && sessions.length === 0 && <p className="muted">No sessions yet.</p>}
        {sessions.length > 0 && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={onlyFlagged}
                onChange={(e) => {
                  setOnlyFlagged(e.target.checked);
                }}
              />
              <span>Only flagged sessions</span>
            </label>
            <div className="table-scroll">
              <table className="data quality">
                <thead>
                  <tr>
                    <th>Session</th>
                    <th className="num">Events</th>
                    <th className="num">Arrived</th>
                    <th className="num">Refused</th>
                    <th className="num">Page loads</th>
                    <th className="num">Longest silence</th>
                    <th className="num">Hidden</th>
                    <th className="num">Offline</th>
                    {groupWork && (
                      <th className="num" title="Time without a live connection to the group">
                        Apart from group
                      </th>
                    )}
                    <th className="num">Clock offset</th>
                    <th className="num">Upload delay</th>
                    <th className="num">Check-ins</th>
                    {lab && (
                      <>
                        <th
                          className="num"
                          title="Time covered by webcam windows; frames with a face"
                        >
                          Webcam
                        </th>
                        <th className="num" title="Time covered by mouse windows">
                          Mouse
                        </th>
                      </>
                    )}
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <QualityRow key={s.sessionId} quality={s} groupWork={groupWork} lab={lab} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <details className="quality-legend">
          <summary>What the flags mean</summary>
          <dl>
            {QualityFlag.options.map((flag) => (
              <div key={flag}>
                <dt>{FLAG_LABEL[flag].label}</dt>
                <dd>{FLAG_LABEL[flag].text}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small">
            “Arrived” counts the events the browser numbered; events lost at the very end of a page
            load can’t be seen. Upload delay is the time from an event to the server storing it,
            median and longest. “Apart from group”, in group work, is the time a member’s live
            connection to the group was closed. In lab studies, “Webcam” and “Mouse” are the share
            of the time with the tasks on screen that the signal’s windows cover, and for the webcam
            the share of frames with a face; a dash means the participant did not agree to it.
          </p>
        </details>
      </Section>
    </div>
  );
}

function ms(value: number | null): string {
  return value === null ? '–' : duration(value);
}

function signalCell(c: SignalCoverage | null): string {
  if (c === null) return '–';
  const face = c.faceShare === null ? '' : `, face ${percent(c.faceShare)}`;
  return `${percent(c.coverage)}${face}`;
}

function QualityRow({
  quality: q,
  groupWork,
  lab,
}: {
  quality: SessionQuality;
  groupWork: boolean;
  lab: boolean;
}): ReactNode {
  const { study } = useStudy();
  return (
    <tr data-flagged={q.flags.length > 0 || undefined}>
      <td>
        <Link href={sessionHref(study, q)}>
          {q.participantCode}, session {q.index}
        </Link>
        {q.status === 'active' && <span className="tag">running</span>}
      </td>
      <td className="num">
        {q.received}
        {q.expected !== null && <span className="muted"> / {q.expected}</span>}
      </td>
      <td className="num">{percent(q.coverage)}</td>
      <td className="num">{q.rejected}</td>
      <td className="num">{q.pageLoads}</td>
      <td className="num">{ms(q.longestSilenceMs)}</td>
      <td className="num">{q.hiddenMs > 0 ? ms(q.hiddenMs) : '–'}</td>
      <td className="num">{q.offlineMs > 0 ? ms(q.offlineMs) : '–'}</td>
      {groupWork && <td className="num">{q.apartMs ? ms(q.apartMs) : '–'}</td>}
      <td className="num">
        {q.clockOffsetMs === null
          ? '–'
          : `${String(q.clockOffsetMs)} ± ${String(q.clockSpreadMs ?? 0)} ms`}
      </td>
      <td className="num">
        {q.uploadDelayMedianMs === null
          ? '–'
          : `${ms(q.uploadDelayMedianMs)} / ${ms(q.uploadDelayMaxMs)}`}
      </td>
      <td className="num">
        {q.checkinsAnswered} of {q.checkinsShown}
      </td>
      {lab && (
        <>
          <td className="num">{signalCell(q.signals.face)}</td>
          <td className="num">{signalCell(q.signals.mouse)}</td>
        </>
      )}
      <td>
        <QualityFlags flags={q.flags} />
      </td>
    </tr>
  );
}

export function QualityFlags({ flags }: { flags: readonly QualityFlag[] }): ReactNode {
  if (flags.length === 0) return <span className="muted">none</span>;
  return (
    <span className="flag-list">
      {flags.map((flag) => (
        <span key={flag} className="tag" data-tone="warn" title={FLAG_LABEL[flag].text}>
          {FLAG_LABEL[flag].label}
        </span>
      ))}
    </span>
  );
}

/** Sessions running now, asked again every few seconds while the page is visible. */
function LivePanel({ studyId }: { studyId: string }): ReactNode {
  const { study } = useStudy();
  const [live, setLive] = useState<{ sessions: LiveSession[]; at: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const load = (): void => {
      if (document.visibilityState !== 'visible') return;
      api(`/studies/${studyId}/live`, { schema: LiveResponse }).then(
        (body) => {
          if (stopped) return;
          setLive({ sessions: body.live, at: Date.now() });
          setProblem(null);
        },
        (error: unknown) => {
          if (!stopped) setProblem(errorMessage(error));
        },
      );
    };
    load();
    const timer = setInterval(load, LIVE_POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [studyId]);

  const all = live?.sessions ?? [];
  const waiting = all.filter((s) => s.groupState === 'waiting');
  const sessions = all.filter((s) => s.groupState !== 'waiting');
  const groups = new Set(sessions.flatMap((s) => (s.groupCode ? [s.groupCode] : []))).size;
  return (
    <Section
      icon="activity"
      title="Active now"
      hint={
        live
          ? [
              `${String(sessions.length)} ${sessions.length === 1 ? 'session' : 'sessions'} running`,
              groups > 0 && `${String(groups)} ${groups === 1 ? 'group' : 'groups'}`,
              waiting.length > 0 && `${String(waiting.length)} waiting for a group`,
              `updated every ${String(LIVE_POLL_MS / 1000)} s`,
            ]
              .filter(Boolean)
              .join(' · ')
          : 'Sessions running at the moment'
      }
    >
      {problem && <Alert tone="error">{problem}</Alert>}
      {live && all.length === 0 && <p className="muted">Nobody is in a session right now.</p>}
      {waiting.length > 0 && live && (
        <div className="live-waiting">
          <h3>Waiting room</h3>
          <ul className="live-list">
            {waiting.map((s) => (
              <li key={s.sessionId}>
                <span className="live-dot" data-waiting="true" aria-hidden="true" />
                <Link href={sessionHref(study, s)}>
                  {s.participantCode}, session {s.index}
                </Link>
                <span className="muted small">
                  waiting {duration(Math.max(0, live.at - Date.parse(s.startedAt)))} for a group
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sessions.length > 0 && live && (
        <ul className="live-list">
          {sessions.map((s) => {
            const quiet = live.at - Date.parse(s.lastSeenAt) > 2 * 60_000;
            return (
              <li key={s.sessionId} data-quiet={quiet || undefined}>
                <span className="live-dot" aria-hidden="true" />
                <Link href={sessionHref(study, s)}>
                  {s.participantCode}, session {s.index}
                </Link>
                {s.groupCode && (
                  <Link className="tag" href={groupHref(study, s.groupCode)}>
                    {s.groupCode}
                  </Link>
                )}
                {s.groupState === 'alone' && <span className="tag">alone</span>}
                <span className="muted small">
                  started {duration(live.at - Date.parse(s.startedAt))} ago · last heard{' '}
                  {duration(Math.max(0, live.at - Date.parse(s.lastSeenAt)))} ago ·{' '}
                  {s.eventsLastMinute} events in the last minute
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
