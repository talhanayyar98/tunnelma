import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';

/** A UUIDv7. Ids sort by creation time. Used for every entity and event. */
export const Id = z.uuid({ version: 'v7' });
export type Id = z.infer<typeof Id>;

/**
 * Makes a new UUIDv7. Unlike `crypto.randomUUID`, this also works on plain http. `at` (ms since
 * the epoch) sets the time in the id; the seed script uses it for events in the past.
 */
export function newId(at?: number): Id {
  return at === undefined ? uuidv7() : uuidv7({ msecs: at });
}

/** Lowercase words joined by hyphens, such as `py-loops`. Used for task and item ids. */
export const Slug = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and hyphens.');
export type Slug = z.infer<typeof Slug>;

/** ISO 8601 date and time in UTC, such as `2026-12-11T10:00:00.000Z`. */
export const IsoDateTime = z.iso.datetime();
