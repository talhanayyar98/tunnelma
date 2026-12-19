'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import type { LivePhase } from '../../lib/live/group-live';
import { Icon } from '../ui/icons';
import { StateCard } from '../ui/state-card';

type Waiting = Extract<LivePhase, { kind: 'waiting' }>;

/** "Keep waiting" puts the offer to start alone away for this long. */
const KEEP_WAITING_MS = 60_000;

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, everyMs);
    return () => {
      clearInterval(timer);
    };
  }, [everyMs]);
  return now;
}

/** "12 s" or "1 min 05 s": the same in English and Finnish. */
function waitedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes === 0
    ? `${String(rest)} s`
    : `${String(minutes)} min ${String(rest).padStart(2, '0')} s`;
}

/**
 * Before the group is complete: who is here, for how long, and after the study's wait limit the
 * choice to start alone. Leaving ends the session, as Finish does.
 */
export function WaitingRoom({
  phase,
  online,
  onAlone,
  onLeave,
}: {
  phase: Waiting;
  online: boolean;
  onAlone: () => void;
  onLeave: () => void;
}): ReactNode {
  const t = useT();
  const now = useNow(1_000);
  const [keepUntil, setKeepUntil] = useState(0);
  const others = phase.size - 1;
  const canAlone = phase.aloneFrom !== null && now >= phase.aloneFrom && now >= keepUntil;

  return (
    <StateCard
      icon="users"
      title={t.waiting.title}
      actions={
        <>
          {canAlone && (
            <>
              <button type="button" className="primary" disabled={!online} onClick={onAlone}>
                <Icon name="user" /> {t.waiting.startAlone}
              </button>
              <button
                type="button"
                onClick={() => {
                  setKeepUntil(Date.now() + KEEP_WAITING_MS);
                }}
              >
                <Icon name="clock" /> {t.waiting.keepWaiting}
              </button>
            </>
          )}
          <button type="button" className="ghost" onClick={onLeave}>
            <Icon name="log-out" /> {t.waiting.leave}
          </button>
        </>
      }
    >
      <p>{t.waiting.together(others)}</p>
      <div className="waiting-seats" role="status" aria-live="polite">
        <span className="seats" aria-hidden="true">
          {Array.from({ length: phase.size }, (_, i) => (
            <span key={i} className="seat" data-taken={i < phase.waiting} />
          ))}
        </span>
        <strong>{t.waiting.here(phase.waiting, phase.size)}</strong>
      </div>
      <p className="subtle">
        {t.waiting.waitedFor(waitedText(now - phase.since))}
        {!online && t.waiting.reconnecting}
      </p>
      {canAlone && <p>{t.waiting.alone}</p>}
    </StateCard>
  );
}
