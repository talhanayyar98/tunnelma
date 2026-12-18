/**
 * The API's rate limits. They are kept in memory: there is one API process (ADR 0013), so no
 * shared store is needed, and a restart forgets them. Over a limit, the API answers 429 with
 * Retry-After (the live connection closes instead), and the browser's event queue waits and
 * sends again. Where nobody is logged in (joining, logging in) only failures count, so a class of
 * a hundred behind one university address still gets in.
 */
export interface Limit {
  /** What is counted. */
  counts: 'requests' | 'failures' | 'messages';
  /** Whose count it is. */
  per: string;
  max: number;
  windowMs: number;
  /** What it guards against. */
  why: string;
}

export const LIMITS = {
  login: {
    counts: 'failures',
    per: 'address and email',
    max: 10,
    windowMs: 15 * 60_000,
    why: 'guessing a password',
  },
  codes: {
    counts: 'failures',
    per: 'address',
    max: 100,
    windowMs: 5 * 60_000,
    why: 'guessing a study code or a personal code',
  },
  events: {
    counts: 'requests',
    per: 'participant',
    max: 120,
    windowMs: 60_000,
    why: 'flooding the database; the browser sends a batch every 2 s',
  },
  support: {
    counts: 'requests',
    per: 'participant',
    max: 60,
    windowMs: 60_000,
    why: 'load; the browser asks every 5 s',
  },
  live: {
    counts: 'messages',
    per: 'live connection (one per session)',
    max: 600,
    windowMs: 10_000,
    why: 'flooding the other members; typing makes many messages',
  },
  chat: {
    counts: 'messages',
    per: 'live connection (one per session)',
    max: 20,
    windowMs: 60_000,
    why: 'chat spam; more are dropped',
  },
  exports: {
    counts: 'requests',
    per: 'researcher',
    max: 10,
    windowMs: 10 * 60_000,
    why: 'load; an export reads every event of a study',
  },
  llmTry: {
    counts: 'requests',
    per: 'researcher',
    max: 20,
    windowMs: 10 * 60_000,
    why: "the language model's cost",
  },
} as const satisfies Record<string, Limit>;

export type LimitName = keyof typeof LIMITS;
