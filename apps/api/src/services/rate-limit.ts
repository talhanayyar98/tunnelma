/**
 * Rate limits in memory (limits.ts says which, and why in memory). Each kind keeps one count per
 * key in a fixed window; keys whose window has passed are dropped as the map grows.
 */
import type { RequestHandler, Response } from 'express';

import { HttpError } from '../http';
import type { Limit } from '../limits';

/** Above this many keys, a new key first drops those whose window has passed. */
const SWEEP_AT = 10_000;

class Windows {
  readonly #entries = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly windowMs: number) {}

  /** Adds one to the key's count; returns the count and when its window ends. */
  add(key: string, now: number): { count: number; resetAt: number } {
    const entry = this.get(key, now);
    if (entry) {
      entry.count += 1;
      return entry;
    }
    if (this.#entries.size >= SWEEP_AT) {
      for (const [k, e] of this.#entries) if (e.resetAt <= now) this.#entries.delete(k);
    }
    const added = { count: 1, resetAt: now + this.windowMs };
    this.#entries.set(key, added);
    return added;
  }

  get(key: string, now: number): { count: number; resetAt: number } | undefined {
    const entry = this.#entries.get(key);
    if (entry && entry.resetAt <= now) {
      this.#entries.delete(key);
      return undefined;
    }
    return entry;
  }

  delete(key: string): void {
    this.#entries.delete(key);
  }
}

const seconds = (ms: number): number => Math.max(1, Math.ceil(ms / 1000));

/** Answers 429 with Retry-After: too many failures, or too many requests. */
export function tooMany(
  res: Response,
  waitSeconds: number,
  code: 'too_many_attempts' | 'too_many_requests',
  message: string,
): never {
  res.set('retry-after', String(waitSeconds));
  throw new HttpError(429, code, message);
}

/** Counts failures per key and blocks a key after too many within a time window. */
export class FailureLimiter {
  readonly #windows: Windows;

  constructor(private readonly limit: Pick<Limit, 'max' | 'windowMs'>) {
    this.#windows = new Windows(limit.windowMs);
  }

  /** Seconds until the key may try again; 0 if it may now. */
  blockedFor(key: string, now: number): number {
    const entry = this.#windows.get(key, now);
    return entry && entry.count >= this.limit.max ? seconds(entry.resetAt - now) : 0;
  }

  fail(key: string, now: number): void {
    this.#windows.add(key, now);
  }

  reset(key: string): void {
    this.#windows.delete(key);
  }
}

/** Counts requests per key; past the limit within a window, the key waits for the next. */
export class RequestLimiter {
  readonly #windows: Windows;

  constructor(private readonly limit: Pick<Limit, 'max' | 'windowMs'>) {
    this.#windows = new Windows(limit.windowMs);
  }

  /** Counts a request: 0 if it may go ahead, else the seconds until the key may send again. */
  take(key: string, now: number): number {
    const entry = this.#windows.add(key, now);
    return entry.count > this.limit.max ? seconds(entry.resetAt - now) : 0;
  }
}

/**
 * Middleware after a login check: counts each request against whoever `keyOf` names (the
 * participant or the researcher) and answers 429 past the limit.
 */
export function limitRequests(
  limit: Limit,
  keyOf: (res: Response) => string,
  now: () => Date,
): RequestHandler {
  const limiter = new RequestLimiter(limit);
  return (_req, res, next) => {
    const wait = limiter.take(keyOf(res), now().getTime());
    if (wait > 0)
      tooMany(res, wait, 'too_many_requests', 'Too many requests. Try again in a moment.');
    next();
  };
}
