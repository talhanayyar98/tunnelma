/**
 * The session clock behind every event's `clientMono`: milliseconds since the session started.
 * Adapted from the study kit's SessionClock.
 *
 * Within one page load, time comes from `performance.now()`, which is monotonic and not affected
 * by changes to the device clock. No monotonic clock spans page loads, so after a reload the
 * clock continues from the last moment the page was known to be alive, plus the wall-clock time
 * since then (never less than zero, so the clock never goes backwards).
 */

/** Where the clock reads time from; injected so tests can use fake time. */
export interface TimeSource {
  /** Monotonic ms (`performance.now()`). */
  now(): number;
  /** Wall-clock Unix ms (`Date.now()`); can jump. */
  wallNow(): number;
}

export const browserTimeSource: TimeSource = {
  now: () => performance.now(),
  wallNow: () => Date.now(),
};

/** The last moment the session is known to have been alive; saved so a reload can continue. */
export interface LastSeen {
  t: number;
  wallClockMs: number;
}

export class SessionClock {
  readonly #src: TimeSource;
  /** Session time at `#perfStart`. */
  readonly #tStart: number;
  readonly #perfStart: number;

  private constructor(src: TimeSource, tStart: number) {
    this.#src = src;
    this.#tStart = tStart;
    this.#perfStart = src.now();
  }

  /** A clock that reads `t` now: 0 for a new session. */
  static startingAt(t: number, src: TimeSource = browserTimeSource): SessionClock {
    return new SessionClock(src, Math.max(0, t));
  }

  /** Continue after a reload from the last moment the previous page saved. */
  static resume(lastSeen: LastSeen, src: TimeSource = browserTimeSource): SessionClock {
    const gap = Math.max(0, src.wallNow() - lastSeen.wallClockMs);
    return new SessionClock(src, lastSeen.t + gap);
  }

  /** Current session time in ms, to the microsecond. */
  now(): number {
    return round3(this.#src.now() - this.#perfStart + this.#tStart);
  }

  wallNow(): number {
    return this.#src.wallNow();
  }

  lastSeen(): LastSeen {
    return { t: this.now(), wallClockMs: this.#src.wallNow() };
  }
}

export function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
