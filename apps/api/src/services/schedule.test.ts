import { describe, expect, it } from 'vitest';

import type { ScheduledSessionDoc, SessionDoc } from '../db';
import { progressOf } from './schedule';

const at = (iso: string): Date => new Date(`2026-12-${iso}:00.000Z`);
const now = at('10T12:00');

const scheduled = (overrides: Partial<ScheduledSessionDoc> = {}): ScheduledSessionDoc => ({
  title: 'Week',
  taskSetId: null,
  opensAt: null,
  minGapHours: null,
  tasks: [{ id: 'py-a', version: 'aaaaaaaaaaaa' }],
  ...overrides,
});

type Facts = Pick<SessionDoc, 'index' | 'status' | 'endReason' | 'endedAt'>;
const ended = (
  index: number,
  endedAt: Date,
  endReason: Facts['endReason'] = 'finished',
): Facts => ({
  index,
  status: 'ended',
  endReason,
  endedAt,
});

const study = { schedule: [scheduled(), scheduled(), scheduled()] };

describe('progressOf', () => {
  it('opens the first session at once', () => {
    const progress = progressOf(study, [], { isTest: false, now });
    expect(progress.next).toEqual({ index: 1, attempt: 1, open: true, opensAt: null });
    expect(progress.sessions.map((s) => s.state)).toEqual(['open', 'later', 'later']);
  });

  it('moves on once a session was finished or left, but not after a timeout', () => {
    const left = progressOf(study, [ended(1, at('09T10:00'), 'left')], { isTest: false, now });
    expect(left.next).toMatchObject({ index: 2, attempt: 1, open: true });
    expect(left.sessions.map((s) => s.state)).toEqual(['done', 'open', 'later']);

    const timedOut = progressOf(study, [ended(1, at('09T10:00'), 'timeout')], {
      isTest: false,
      now,
    });
    expect(timedOut.next).toMatchObject({ index: 1, attempt: 2, open: true });
  });

  it('shows the session in progress', () => {
    const progress = progressOf(
      study,
      [ended(1, at('09T10:00')), { index: 2, status: 'active', endReason: null, endedAt: null }],
      { isTest: false, now },
    );
    expect(progress.sessions.map((s) => s.state)).toEqual(['done', 'active', 'later']);
  });

  it('waits for the opening date and the gap, whichever is later', () => {
    const dated = {
      schedule: [scheduled(), scheduled({ opensAt: at('11T08:00'), minGapHours: 48 }), scheduled()],
    };
    // Ended on the 10th at 10:00: the 48-hour gap ends on the 12th, after the opening date.
    const progress = progressOf(dated, [ended(1, at('10T10:00'))], { isTest: false, now });
    expect(progress.next).toEqual({
      index: 2,
      attempt: 1,
      open: false,
      opensAt: at('12T10:00'),
    });
    expect(progress.sessions[1]).toMatchObject({ state: 'waiting', opensAt: at('12T10:00') });

    const later = progressOf(dated, [ended(1, at('10T10:00'))], {
      isTest: false,
      now: at('12T10:00'),
    });
    expect(later.next).toMatchObject({ index: 2, open: true });
  });

  it('lets test participants skip dates and gaps', () => {
    const dated = { schedule: [scheduled(), scheduled({ opensAt: at('20T08:00') })] };
    const progress = progressOf(dated, [ended(1, at('10T10:00'))], { isTest: true, now });
    expect(progress.next).toMatchObject({ index: 2, open: true, opensAt: null });
  });

  it('has nothing next when every session is done', () => {
    const sessions = [1, 2, 3].map((i) => ended(i, at('09T10:00')));
    const progress = progressOf(study, sessions, { isTest: false, now });
    expect(progress.next).toBeNull();
    expect(progress.sessions.every((s) => s.state === 'done')).toBe(true);
  });
});
