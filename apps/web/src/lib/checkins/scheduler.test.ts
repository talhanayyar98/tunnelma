import type { CheckinConfig } from '@tunnelma/shared';
import { DEFAULT_CHECKIN_CONFIG } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import type { CheckinCue } from './scheduler';
import { CheckinScheduler, formatSeconds } from './scheduler';

const SEC = 1000;

/** No jitter unless a test asks for it: random() = 0.5 gives a spread of 0. */
function scheduler(overrides: Partial<CheckinConfig> = {}, random = () => 0.5) {
  return new CheckinScheduler({ ...DEFAULT_CHECKIN_CONFIG, ...overrides }, random);
}

/** Advances second by second and returns the first cue with the time it came. */
function runUntilCue(s: CheckinScheduler, maxSec: number): { cue: CheckinCue; at: number } | null {
  for (let i = 0; i < maxSec; i++) {
    const cue = s.advance(SEC);
    if (cue) return { cue, at: s.time / SEC };
  }
  return null;
}

describe('CheckinScheduler: timer', () => {
  it('cues every 5 minutes of task time, counted from when the last card closed', () => {
    const s = scheduler();
    expect(runUntilCue(s, 299)).toBeNull();
    expect(s.advance(SEC)).toEqual({
      trigger: 'timer',
      reason: 'Regular check-in, about every 5 min of task time',
    });
    s.opened();
    expect(runUntilCue(s, 30)).toBeNull(); // no second card while one is open
    s.closed(); // at 330 s
    expect(runUntilCue(s, 600)?.at).toBe(630);
  });

  it('spreads the timer by up to the jitter', () => {
    expect(
      runUntilCue(
        scheduler({}, () => 0),
        400,
      )?.at,
    ).toBe(270);
    expect(
      runUntilCue(
        scheduler({}, () => 0.999_999),
        400,
      )?.at,
    ).toBe(330);
  });

  it('never cues when check-ins are off', () => {
    const s = scheduler({ enabled: false });
    expect(runUntilCue(s, 3_600)).toBeNull();
    for (let i = 0; i < 5; i++) expect(s.runFinished(true)).toBeNull();
  });
});

describe('CheckinScheduler: failed runs', () => {
  it('cues after 3 failed runs within 2 minutes', () => {
    const s = scheduler();
    expect(s.runFinished(true)).toBeNull();
    s.advance(50 * SEC);
    expect(s.runFinished(true)).toBeNull();
    s.advance(50 * SEC);
    expect(s.runFinished(true)).toEqual({
      trigger: 'failed_runs',
      reason: '3 failed runs in 2 min',
    });
  });

  it('forgets failures older than the window, and after a passing run', () => {
    const s = scheduler();
    s.runFinished(true);
    s.advance(100 * SEC);
    s.runFinished(true);
    s.advance(30 * SEC);
    expect(s.runFinished(true)).toBeNull(); // the first is now 130 s old

    const t = scheduler();
    t.runFinished(true);
    t.runFinished(true);
    t.runFinished(false);
    expect(t.runFinished(true)).toBeNull();
  });

  it('is dropped within the minimum gap after a card', () => {
    const s = scheduler();
    s.opened();
    s.closed();
    s.advance(60 * SEC);
    s.runFinished(true);
    s.runFinished(true);
    expect(s.runFinished(true)).toBeNull();
    s.advance(60 * SEC);
    expect(s.runFinished(true)).not.toBeNull(); // still 3 within the window, and the gap is over
  });
});

describe('CheckinScheduler: idle after an error', () => {
  it('cues once after 90 s without editing after a failed run', () => {
    const s = scheduler({ intervalSec: 3_600 });
    s.advance(200 * SEC); // past the minimum gap
    s.runFinished(true);
    s.advance(60 * SEC);
    s.edited(); // the idle time starts again
    expect(runUntilCue(s, 89)).toBeNull();
    expect(s.advance(SEC)).toEqual({
      trigger: 'idle_after_error',
      reason: 'No editing for 90 s after a failed run',
    });
    s.opened();
    s.closed();
    expect(runUntilCue(s, 600)).toBeNull();
  });

  it('does not cue after a passing run', () => {
    const s = scheduler({ intervalSec: 3_600 });
    s.advance(200 * SEC);
    s.runFinished(true);
    s.runFinished(false);
    expect(runUntilCue(s, 600)).toBeNull();
  });
});

describe('formatSeconds', () => {
  it('uses minutes when whole', () => {
    expect(formatSeconds(120)).toBe('2 min');
    expect(formatSeconds(90)).toBe('90 s');
  });
});
