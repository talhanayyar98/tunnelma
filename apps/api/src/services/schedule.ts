/** Where a participant is in a study's schedule, and when their next session opens. */
import type { ScheduledSessionState } from '@tunnelma/shared';

import type { SessionDoc, StudyDoc } from '../db';

const HOUR_MS = 3_600_000;

export interface ScheduledProgress {
  index: number;
  title: string;
  tasks: number;
  state: ScheduledSessionState;
  /** When a waiting session opens; null otherwise. */
  opensAt: Date | null;
}

export interface Progress {
  sessions: ScheduledProgress[];
  /** The scheduled session to do next, and the attempt it would be; null when all are done. */
  next: { index: number; attempt: number; open: boolean; opensAt: Date | null } | null;
}

type SessionFacts = Pick<SessionDoc, 'index' | 'status' | 'endReason' | 'endedAt'>;

/** A scheduled session is done once an attempt at it was finished or left; a timeout is not. */
export function isComplete(session: Pick<SessionDoc, 'status' | 'endReason'>): boolean {
  return (
    session.status === 'ended' && (session.endReason === 'finished' || session.endReason === 'left')
  );
}

/**
 * Sessions are done in order. The next one opens when the previous one has ended, and not before
 * its opening date or the minimum gap after the previous one; test participants skip both.
 */
export function progressOf(
  study: Pick<StudyDoc, 'schedule'>,
  sessions: readonly SessionFacts[],
  options: { isTest: boolean; now: Date },
): Progress {
  const completedAt = new Map<number, Date>();
  for (const s of sessions) {
    if (!isComplete(s) || !s.endedAt) continue;
    const before = completedAt.get(s.index);
    if (!before || s.endedAt > before) completedAt.set(s.index, s.endedAt);
  }
  const active = sessions.find((s) => s.status === 'active');
  const nextIndex = study.schedule.findIndex((_, i) => !completedAt.has(i + 1)) + 1;

  let next: Progress['next'] = null;
  const scheduled = study.schedule[nextIndex - 1];
  if (scheduled) {
    let opensAt: Date | null = null;
    if (!options.isTest) {
      const previous = completedAt.get(nextIndex - 1);
      const times = [
        scheduled.opensAt,
        previous && scheduled.minGapHours !== null
          ? new Date(previous.getTime() + scheduled.minGapHours * HOUR_MS)
          : null,
      ].filter((t): t is Date => t !== null);
      const latest = times.reduce<Date | null>((a, t) => (a && a > t ? a : t), null);
      opensAt = latest && latest > options.now ? latest : null;
    }
    next = {
      index: nextIndex,
      attempt: sessions.filter((s) => s.index === nextIndex).length + 1,
      open: opensAt === null,
      opensAt,
    };
  }

  return {
    next,
    sessions: study.schedule.map((s, i) => {
      const index = i + 1;
      const state: ScheduledSessionState = completedAt.has(index)
        ? 'done'
        : active?.index === index
          ? 'active'
          : index === next?.index
            ? next.open
              ? 'open'
              : 'waiting'
            : 'later';
      return {
        index,
        title: s.title,
        tasks: s.tasks.length,
        state,
        opensAt: state === 'waiting' ? (next?.opensAt ?? null) : null,
      };
    }),
  };
}
