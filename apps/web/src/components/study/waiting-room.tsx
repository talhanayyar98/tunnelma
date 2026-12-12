'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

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

export function waitedText(ms: number): string {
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
  const now = useNow(1_000);
  const [keepUntil, setKeepUntil] = useState(0);
  const others = phase.size - 1;
  const canAlone = phase.aloneFrom !== null && now >= phase.aloneFrom && now >= keepUntil;

  return (
    <StateCard
      icon="users"
      title="Waiting for your group"
      actions={
        <>
          {canAlone && (
            <>
              <button type="button" className="primary" disabled={!online} onClick={onAlone}>
                <Icon name="user" /> Start on my own
              </button>
              <button
                type="button"
                onClick={() => {
                  setKeepUntil(Date.now() + KEEP_WAITING_MS);
                }}
              >
                <Icon name="clock" /> Keep waiting
              </button>
            </>
          )}
          <button type="button" className="ghost" onClick={onLeave}>
            <Icon name="log-out" /> Leave
          </button>
        </>
      }
    >
      <p>
        You will work together with{' '}
        {others === 1 ? 'one other student' : `${String(others)} others`} on the tasks. They start
        as soon as your group is complete.
      </p>
      <div className="waiting-seats" role="status" aria-live="polite">
        <span className="seats" aria-hidden="true">
          {Array.from({ length: phase.size }, (_, i) => (
            <span key={i} className="seat" data-taken={i < phase.waiting} />
          ))}
        </span>
        <strong>
          {String(phase.waiting)} of {String(phase.size)} here
        </strong>
      </div>
      <p className="subtle">
        Waiting for {waitedText(now - phase.since)}
        {!online && ' · reconnecting…'}
      </p>
      {canAlone && (
        <p>
          No one else has come yet. You can keep waiting, or start the tasks on your own: you then
          work alone for the whole session.
        </p>
      )}
    </StateCard>
  );
}
