import { describe, expect, it } from 'vitest';

import type { TimeSource } from './clock';
import { SessionClock } from './clock';

function fakeTime(perf = 1_000, wall = 1_700_000_000_000) {
  const time = { perf, wall };
  const src: TimeSource = { now: () => time.perf, wallNow: () => time.wall };
  const advance = (ms: number) => {
    time.perf += ms;
    time.wall += ms;
  };
  return { time, src, advance };
}

describe('SessionClock', () => {
  it('starts at zero and follows the monotonic clock, not the wall clock', () => {
    const { time, src, advance } = fakeTime();
    const clock = SessionClock.startingAt(0, src);
    expect(clock.now()).toBe(0);
    advance(1_234.5678);
    expect(clock.now()).toBe(1_234.568);
    time.wall -= 60_000; // the device clock is set back a minute
    expect(clock.now()).toBe(1_234.568);
  });

  it('never starts below zero', () => {
    expect(SessionClock.startingAt(-50, fakeTime().src).now()).toBe(0);
  });

  it('continues after a reload from the last moment seen, plus the time away', () => {
    const { src, advance } = fakeTime();
    const before = SessionClock.startingAt(0, src);
    advance(10_000);
    const lastSeen = before.lastSeen();
    advance(5_000); // the page was closed for 5 s
    const after = SessionClock.resume(lastSeen, fakeTime(20, lastSeen.wallClockMs + 5_000).src);
    expect(after.now()).toBe(15_000);
  });

  it('does not go backwards after a reload when the wall clock went back', () => {
    const lastSeen = { t: 10_000, wallClockMs: 1_700_000_000_000 };
    const clock = SessionClock.resume(lastSeen, fakeTime(5, lastSeen.wallClockMs - 60_000).src);
    expect(clock.now()).toBe(10_000);
  });
});
