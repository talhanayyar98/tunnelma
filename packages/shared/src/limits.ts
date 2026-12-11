/** Limits shared by the browser and the API, so both sides agree on what is valid. */

/** Longest time one run (code plus tests) may take before the runner stops it. */
export const RUN_TIME_LIMIT_MS = 5_000;

/** stdout and stderr are each cut to this many characters in `code.run` events. */
export const RUN_OUTPUT_LIMIT = 4_096;

/** Longest code accepted in `code.snapshot` and `code.edit` events, in characters. */
export const CODE_LIMIT = 100_000;

/** Most events the browser sends in one batch, and the time it waits before sending. */
export const BATCH_MAX_EVENTS = 50;
export const BATCH_INTERVAL_MS = 2_000;

/** Largest request body the events endpoint accepts. */
export const BATCH_MAX_BYTES = 512 * 1024;
