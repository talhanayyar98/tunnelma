/**
 * Compares the device clock with the server's, so every event can carry `clockOffsetMs` (server
 * time minus device time) and the readings are kept as `clock.sync` events. Adapted from the
 * study kit's ClockSync: a burst of readings at the start and whenever the page comes back (the
 * device may have slept), then a few every interval. Readings run one after another, never in
 * parallel, so they don't slow each other down.
 */
import { TimeResponse } from '@tunnelma/shared';

import type { TimeSource } from './clock';
import { browserTimeSource, round3 } from './clock';

export interface ClockReading {
  /** Server time minus device time, measured at the midpoint of the round trip. */
  offsetMs: number;
  rttMs: number;
}

/**
 * The offset estimate: the median offset of the faster half of the readings. A slow round trip
 * says little about when the server read its clock, so those readings are left out.
 */
export function estimateOffset(readings: readonly ClockReading[]): number | undefined {
  if (!readings.length) return undefined;
  const fastest = [...readings]
    .sort((a, b) => a.rttMs - b.rttMs)
    .slice(0, Math.ceil(readings.length / 2))
    .map((r) => r.offsetMs)
    .sort((a, b) => a - b);
  const mid = Math.floor(fastest.length / 2);
  const median =
    fastest.length % 2 ? fastest[mid] : ((fastest[mid - 1] ?? 0) + (fastest[mid] ?? 0)) / 2;
  return median === undefined ? undefined : round3(median);
}

/** One reading of the server clock through `GET /api/time`. */
export async function readServerClock(
  signal: AbortSignal,
  src: TimeSource = browserTimeSource,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<ClockReading> {
  const sentWall = src.wallNow();
  const sent = src.now();
  const res = await fetchFn('/api/time', { cache: 'no-store', signal });
  const received = src.now();
  if (!res.ok) throw new Error(`The time server answered ${String(res.status)}.`);
  const { serverTime } = TimeResponse.parse(await res.json());
  const rttMs = received - sent;
  return { offsetMs: round3(serverTime - (sentWall + rttMs / 2)), rttMs: round3(rttMs) };
}

export interface ClockSyncOptions {
  read: (signal: AbortSignal) => Promise<ClockReading>;
  /** Called after each round with its readings and the new estimate. */
  onRound: (readings: ClockReading[], estimateMs: number) => void;
  intervalMs?: number;
  startReadings?: number;
  roundReadings?: number;
}

export class ClockSync {
  readonly #options: Required<ClockSyncOptions>;
  #abort: AbortController | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;
  #pending = 0;
  #loop: Promise<void> | null = null;
  #estimate: number | undefined;

  constructor(options: ClockSyncOptions) {
    this.#options = { intervalMs: 60_000, startReadings: 5, roundReadings: 3, ...options };
  }

  /** The latest estimate of server time minus device time; undefined before the first round. */
  get estimate(): number | undefined {
    return this.#estimate;
  }

  start(): void {
    if (this.#abort) return;
    this.#abort = new AbortController();
    this.#timer = setInterval(() => {
      this.#ask(this.#options.roundReadings);
    }, this.#options.intervalMs);
    this.#ask(this.#options.startReadings);
  }

  /** A burst now, because the device may have slept or the tab was frozen. */
  again(): void {
    if (this.#abort) this.#ask(this.#options.startReadings);
  }

  stop(): void {
    this.#abort?.abort();
    this.#abort = null;
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
    this.#pending = 0;
  }

  /** For tests: resolves when the readings asked for so far are done. */
  async settled(): Promise<void> {
    while (this.#loop) await this.#loop;
  }

  #ask(readings: number): void {
    this.#pending = Math.max(this.#pending, readings);
    this.#loop ??= this.#run().finally(() => {
      this.#loop = null;
    });
  }

  async #run(): Promise<void> {
    const readings: ClockReading[] = [];
    while (this.#pending > 0 && this.#abort) {
      this.#pending--;
      const { signal } = this.#abort;
      try {
        const reading = await this.#options.read(signal);
        if (signal.aborted) return;
        if (!(reading.rttMs >= 0) || !Number.isFinite(reading.offsetMs)) continue;
        readings.push(reading);
      } catch {
        if (signal.aborted) return;
        // A failed reading ends the round; the next round tries again.
        this.#pending = 0;
      }
    }
    const estimate = estimateOffset(readings);
    if (estimate === undefined) return;
    this.#estimate = estimate;
    this.#options.onRound(readings, estimate);
  }
}
