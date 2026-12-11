import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ClockReading } from './clock-sync';
import { ClockSync, estimateOffset, readServerClock } from './clock-sync';

afterEach(() => {
  vi.useRealTimers();
});

describe('estimateOffset', () => {
  it('uses the median offset of the faster half of the readings', () => {
    const readings: ClockReading[] = [
      { offsetMs: 100, rttMs: 10 },
      { offsetMs: 102, rttMs: 12 },
      { offsetMs: 500, rttMs: 400 }, // slow: says little
      { offsetMs: 104, rttMs: 14 },
      { offsetMs: -300, rttMs: 300 },
    ];
    expect(estimateOffset(readings)).toBe(102);
    expect(estimateOffset(readings.slice(0, 2))).toBe(100);
    expect(estimateOffset([])).toBeUndefined();
  });
});

describe('readServerClock', () => {
  it('measures the offset at the midpoint of the round trip', async () => {
    let perf = 0;
    const src = { now: () => perf, wallNow: () => 1_000_000 };
    const fetch = () => {
      perf += 40; // 40 ms round trip
      return Promise.resolve(Response.json({ serverTime: 1_000_520 }));
    };
    const reading = await readServerClock(new AbortController().signal, src, fetch);
    expect(reading).toEqual({ offsetMs: 500, rttMs: 40 });
  });

  it('fails on an error answer', async () => {
    const fetch = () => Promise.resolve(new Response('', { status: 503 }));
    await expect(readServerClock(new AbortController().signal, undefined, fetch)).rejects.toThrow(
      '503',
    );
  });
});

describe('ClockSync', () => {
  it('reads a burst at the start, then a few each interval, and reports each round', async () => {
    vi.useFakeTimers();
    const rounds: { readings: ClockReading[]; estimate: number }[] = [];
    let n = 0;
    const sync = new ClockSync({
      read: () => Promise.resolve({ offsetMs: 50 + n++, rttMs: 10 }),
      onRound: (readings, estimate) => rounds.push({ readings, estimate }),
      intervalMs: 1_000,
      startReadings: 4,
      roundReadings: 2,
    });
    expect(sync.estimate).toBeUndefined();
    sync.start();
    await sync.settled();
    expect(rounds).toHaveLength(1);
    expect(rounds[0]?.readings).toHaveLength(4);
    expect(sync.estimate).toBe(50.5); // the median of the two fastest (all are equally fast)

    await vi.advanceTimersByTimeAsync(1_000);
    await sync.settled();
    expect(rounds).toHaveLength(2);
    expect(rounds[1]?.readings).toHaveLength(2);

    sync.again();
    await sync.settled();
    expect(rounds[2]?.readings).toHaveLength(4);
    sync.stop();
  });

  it('ends a round at the first failed reading, keeping the readings so far', async () => {
    const rounds: ClockReading[][] = [];
    let n = 0;
    const sync = new ClockSync({
      read: () =>
        n++ === 2
          ? Promise.reject(new Error('offline'))
          : Promise.resolve({ offsetMs: 7, rttMs: 3 }),
      onRound: (readings) => rounds.push(readings),
      startReadings: 5,
    });
    sync.start();
    await sync.settled();
    sync.stop();
    expect(rounds).toEqual([
      [
        { offsetMs: 7, rttMs: 3 },
        { offsetMs: 7, rttMs: 3 },
      ],
    ]);
  });

  it('reports nothing when every reading fails', async () => {
    const onRound = vi.fn();
    const sync = new ClockSync({ read: () => Promise.reject(new Error('offline')), onRound });
    sync.start();
    await sync.settled();
    sync.stop();
    expect(onRound).not.toHaveBeenCalled();
    expect(sync.estimate).toBeUndefined();
  });
});
