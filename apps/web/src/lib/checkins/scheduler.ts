/**
 * Decides when a check-in card appears. Time here is task time: the page advances it only while
 * the tab is visible, so a check-in never waits for a student who has gone away. Three triggers,
 * each set per study:
 *
 * - timer: every `intervalSec` (± `jitterSec`) of task time;
 * - failed_runs: `count` failed runs within `windowSec`;
 * - idle_after_error: no editing for `idleSec` after a failed run.
 *
 * At most one card is open, and two cards are at least `minGapSec` apart. A due timer waits until
 * a card may appear; the other two triggers are dropped if they come at the wrong moment, since
 * a late question would no longer be about that moment.
 */
import type { CheckinConfig } from '@tunnelma/shared';

export interface CheckinCue {
  trigger: 'timer' | 'failed_runs' | 'idle_after_error';
  /** Plain-language reason, shown on the card and logged with it. */
  reason: string;
}

export function formatSeconds(sec: number): string {
  return sec % 60 === 0 ? `${String(sec / 60)} min` : `${String(sec)} s`;
}

export class CheckinScheduler {
  readonly #config: CheckinConfig;
  readonly #random: () => number;
  /** Task time in ms. */
  #t = 0;
  #nextTimerAt: number;
  #lastClosedAt = Number.NEGATIVE_INFINITY;
  #open = false;
  #failures: number[] = [];
  /** Set while the latest run failed: when it failed, and whether the idle cue has been used. */
  #error: { at: number; lastEditAt: number; cued: boolean } | null = null;

  constructor(config: CheckinConfig, random: () => number = Math.random) {
    this.#config = config;
    this.#random = random;
    this.#nextTimerAt = this.#timerDelay();
  }

  /** Task time in ms. */
  get time(): number {
    return this.#t;
  }

  get isOpen(): boolean {
    return this.#open;
  }

  /** Moves task time forward; returns a cue if a card should appear now. */
  advance(ms: number): CheckinCue | null {
    this.#t += Math.max(0, ms);
    const { idleAfterError, intervalSec } = this.#config;

    const error = this.#error;
    if (idleAfterError.enabled && error && !error.cued) {
      const idleFrom = Math.max(error.at, error.lastEditAt);
      if (this.#t - idleFrom >= idleAfterError.idleSec * 1000) {
        error.cued = true;
        if (this.#mayShow()) {
          return {
            trigger: 'idle_after_error',
            reason: `No editing for ${formatSeconds(idleAfterError.idleSec)} after a failed run`,
          };
        }
      }
    }

    if (this.#t >= this.#nextTimerAt && this.#mayShow()) {
      return {
        trigger: 'timer',
        reason: `Regular check-in, about every ${formatSeconds(intervalSec)} of task time`,
      };
    }
    return null;
  }

  /** A run finished. `failed`: it raised an error, timed out or failed a test. */
  runFinished(failed: boolean): CheckinCue | null {
    if (!failed) {
      this.#failures = [];
      this.#error = null;
      return null;
    }
    this.#error = { at: this.#t, lastEditAt: this.#t, cued: false };
    const { failedRuns } = this.#config;
    if (!failedRuns.enabled) return null;
    const windowStart = this.#t - failedRuns.windowSec * 1000;
    this.#failures = [...this.#failures.filter((at) => at >= windowStart), this.#t];
    if (this.#failures.length < failedRuns.count || !this.#mayShow()) return null;
    this.#failures = [];
    return {
      trigger: 'failed_runs',
      reason: `${String(failedRuns.count)} failed runs in ${formatSeconds(failedRuns.windowSec)}`,
    };
  }

  /** The student edited the code. */
  edited(): void {
    if (this.#error) this.#error.lastEditAt = this.#t;
  }

  /** A card appeared. */
  opened(): void {
    this.#open = true;
  }

  /** The card was answered, dismissed or expired. The timer starts again from now. */
  closed(): void {
    this.#open = false;
    this.#lastClosedAt = this.#t;
    this.#nextTimerAt = this.#t + this.#timerDelay();
  }

  #mayShow(): boolean {
    return (
      this.#config.enabled &&
      !this.#open &&
      this.#t - this.#lastClosedAt >= this.#config.minGapSec * 1000
    );
  }

  #timerDelay(): number {
    const { intervalSec, jitterSec } = this.#config;
    const spread = (this.#random() * 2 - 1) * jitterSec;
    return Math.max(1, intervalSec + spread) * 1000;
  }
}
