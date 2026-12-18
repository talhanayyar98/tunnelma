import type { PayloadOf } from '@tunnelma/shared';

export type SignalType = 'signal.face' | 'signal.mouse';

/** Where signal windows go: the session's logger, which stamps and sends them. */
export interface SignalSink {
  /** Session time now (as clientMono). */
  now(): number;
  log<T extends SignalType>(type: T, payload: PayloadOf<T>): unknown;
}

/** A last window shorter than this is not sent when a sensor stops. */
export const MIN_LAST_WINDOW_MS = 1_000;
