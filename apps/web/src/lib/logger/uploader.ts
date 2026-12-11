/**
 * Sends queued events to `POST /api/events` in batches (every 2 s, or sooner when 50 are
 * waiting) and removes them from the queue once the server has answered for them. The retry
 * rules come from the study kit's HTTP sink: only network errors, timeouts and 408, 425, 429 and
 * 5xx answers are retried, with growing delays. The server drops duplicate event ids, so sending
 * an event twice is harmless.
 */
import type { ClientEvent, EventResult } from '@tunnelma/shared';
import {
  BATCH_INTERVAL_MS,
  BATCH_MAX_BYTES,
  BATCH_MAX_EVENTS,
  EventBatchResponse,
} from '@tunnelma/shared';

import type { EventQueue } from './queue';

/** Browsers cap the bodies of `keepalive` requests (sent while a page closes) at 64 KiB in all. */
export const KEEPALIVE_BYTES = 60_000;
const RETRY_STATUSES = new Set([408, 425, 429]);
const STOP_STATUSES = new Set([401, 403, 410]);

/** ok: sending works. retrying: the last attempt failed and will be repeated. stopped: the server refused this participant. */
export type UploadState = 'ok' | 'retrying' | 'stopped';
type Outcome = 'empty' | 'sent' | 'retry' | 'stopped';

export interface UploaderOptions {
  queue: EventQueue;
  sessionId: string;
  token: string;
  fetch?: typeof fetch;
  now?: () => number;
  intervalMs?: number;
  maxEvents?: number;
  maxBytes?: number;
  timeoutMs?: number;
  maxBackoffMs?: number;
  /** Events the server refused; they are removed from the queue, since retrying cannot help. */
  onRejected?: (results: EventResult[]) => void;
  onState?: (state: UploadState) => void;
}

export class Uploader {
  readonly #o: Required<UploaderOptions>;
  #timer: ReturnType<typeof setInterval> | undefined;
  #sending: Promise<Outcome> | null = null;
  #failures = 0;
  #retryAt = 0;
  #state: UploadState = 'ok';

  constructor(options: UploaderOptions) {
    this.#o = {
      fetch: (...args) => fetch(...args),
      now: () => Date.now(),
      intervalMs: BATCH_INTERVAL_MS,
      maxEvents: BATCH_MAX_EVENTS,
      maxBytes: BATCH_MAX_BYTES,
      timeoutMs: 15_000,
      maxBackoffMs: 30_000,
      onRejected: () => undefined,
      onState: () => undefined,
      ...options,
    };
  }

  get state(): UploadState {
    return this.#state;
  }

  start(): void {
    this.#timer ??= setInterval(() => {
      this.nudge();
    }, this.#o.intervalMs);
  }

  stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
  }

  /** Send now, unless a retry is waiting for its delay. */
  nudge(): void {
    if (this.#o.now() >= this.#retryAt) void this.flush();
  }

  /**
   * Send until the queue is empty or a request fails. With `keepalive` (the page is closing),
   * send one batch small enough to survive the page closing.
   */
  flush(options: { keepalive?: boolean } = {}): Promise<Outcome> {
    this.#sending ??= this.#flush(options.keepalive ?? false).finally(() => {
      this.#sending = null;
    });
    return this.#sending;
  }

  /** Send everything, retrying for up to `timeoutMs`. True when the queue is empty. */
  async drain(timeoutMs = 20_000): Promise<boolean> {
    const deadline = this.#o.now() + timeoutMs;
    for (;;) {
      const outcome = await this.flush();
      if (outcome === 'empty') return true;
      if (outcome === 'stopped') return false;
      const now = this.#o.now();
      if (now >= deadline) return false;
      const wait = Math.min(this.#retryAt, deadline) - now;
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  async #flush(keepalive: boolean): Promise<Outcome> {
    for (;;) {
      if (this.#state === 'stopped') return 'stopped';
      const events = await this.#o.queue.peek(this.#o.sessionId, this.#o.maxEvents);
      if (!events.length) return 'empty';
      const limit = keepalive ? KEEPALIVE_BYTES : this.#o.maxBytes;
      const { batch, bytes } = takeBatch(events, limit);
      const outcome = await this.#send(batch, keepalive && bytes <= KEEPALIVE_BYTES);
      if (outcome !== 'sent' || keepalive) return outcome;
    }
  }

  async #send(batch: ClientEvent[], keepalive: boolean): Promise<Outcome> {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      abort.abort();
    }, this.#o.timeoutMs);
    let res: Response;
    try {
      res = await this.#o.fetch('/api/events', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.#o.token}`,
        },
        body: JSON.stringify({ events: batch }),
        cache: 'no-store',
        keepalive,
        signal: abort.signal,
      });
    } catch {
      return this.#failed();
    } finally {
      clearTimeout(timer);
    }

    if (res.ok) {
      const parsed = EventBatchResponse.safeParse(await res.json().catch(() => null));
      const sent = new Set(batch.map((e) => e.eventId));
      const answered = parsed.success
        ? parsed.data.results.filter((r) => r.eventId !== undefined && sent.has(r.eventId))
        : [];
      // An answer that covers none of the events would make the same batch go round forever.
      if (!answered.length) return this.#failed();
      await this.#o.queue.remove(
        this.#o.sessionId,
        answered.map((r) => r.eventId ?? ''),
      );
      const rejected = answered.filter((r) => r.status === 'rejected');
      if (rejected.length) this.#o.onRejected(rejected);
      this.#succeeded();
      return 'sent';
    }
    if (RETRY_STATUSES.has(res.status) || res.status >= 500) return this.#failed();
    if (STOP_STATUSES.has(res.status)) {
      this.#setState('stopped');
      return 'stopped';
    }
    // Any other answer refuses the batch itself (400, 413…). Retrying cannot help and would hold
    // up every later event, so the batch is dropped and reported.
    await this.#o.queue.remove(
      this.#o.sessionId,
      batch.map((e) => e.eventId),
    );
    this.#o.onRejected(
      batch.map((e) => ({
        eventId: e.eventId,
        status: 'rejected',
        details: `HTTP ${String(res.status)}`,
      })),
    );
    this.#succeeded();
    return 'sent';
  }

  #failed(): Outcome {
    this.#failures++;
    const delay = Math.min(this.#o.maxBackoffMs, 1000 * 2 ** (this.#failures - 1));
    this.#retryAt = this.#o.now() + delay;
    this.#setState('retrying');
    return 'retry';
  }

  #succeeded(): void {
    this.#failures = 0;
    this.#retryAt = 0;
    this.#setState('ok');
  }

  #setState(state: UploadState): void {
    if (this.#state === state || this.#state === 'stopped') return;
    this.#state = state;
    this.#o.onState(state);
  }
}

const encoder = new TextEncoder();

/** Events from the front, up to `limit` bytes of JSON, but always at least one. */
export function takeBatch(
  events: readonly ClientEvent[],
  limit: number,
): { batch: ClientEvent[]; bytes: number } {
  const batch: ClientEvent[] = [];
  let bytes = '{"events":[]}'.length;
  for (const event of events) {
    const size = encoder.encode(JSON.stringify(event)).length + 1;
    if (batch.length && bytes + size > limit) break;
    batch.push(event);
    bytes += size;
  }
  return { batch, bytes };
}
