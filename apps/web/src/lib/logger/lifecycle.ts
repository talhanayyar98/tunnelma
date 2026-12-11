/**
 * The unload spill, adapted from the study kit. Browsers abort IndexedDB writes that start while
 * a page is being hidden or closed, but sessionStorage writes are synchronous and survive a
 * reload of the same tab. So when the page may be going away, events not yet safely queued are
 * written to sessionStorage, and the next page load puts them back in the queue.
 */
import { ClientEvent } from '@tunnelma/shared';
import { z } from 'zod';

import { readJson, removeKey, writeJson } from '../storage';
import type { LastSeen } from './clock';

const Spill = z.object({
  v: z.literal(1),
  events: z.array(z.unknown()),
  lastSeen: z.object({ t: z.number(), wallClockMs: z.number() }).nullable(),
});

const spillKey = (sessionId: string): string => `tunnelma:spill:${sessionId}`;

/** Saves the events synchronously. Returns false if sessionStorage is unavailable or full. */
export function spill(
  sessionId: string,
  events: readonly ClientEvent[],
  lastSeen: LastSeen,
): boolean {
  return writeJson('session', spillKey(sessionId), { v: 1, events, lastSeen });
}

export function clearSpill(sessionId: string): void {
  removeKey('session', spillKey(sessionId));
}

/** Reads and removes the spill; events that no longer pass the schema are dropped. */
export function takeSpill(sessionId: string): { events: ClientEvent[]; lastSeen: LastSeen | null } {
  const raw = readJson('session', spillKey(sessionId));
  clearSpill(sessionId);
  const parsed = Spill.safeParse(raw);
  if (!parsed.success) return { events: [], lastSeen: null };
  const events = parsed.data.events.flatMap((e) => {
    const event = ClientEvent.safeParse(e);
    return event.success && event.data.sessionId === sessionId ? [event.data] : [];
  });
  return { events, lastSeen: parsed.data.lastSeen };
}

const lastSeenKey = (sessionId: string): string => `tunnelma:clock:${sessionId}`;
const LastSeenSchema = z.object({ t: z.number().min(0), wallClockMs: z.number() });

/** The session clock's last known moment, kept across tab closes so `clientMono` continues. */
export function saveLastSeen(sessionId: string, lastSeen: LastSeen): void {
  writeJson('local', lastSeenKey(sessionId), lastSeen);
}

export function loadLastSeen(sessionId: string): LastSeen | null {
  const parsed = LastSeenSchema.safeParse(readJson('local', lastSeenKey(sessionId)));
  return parsed.success ? parsed.data : null;
}

export function clearLastSeen(sessionId: string): void {
  removeKey('local', lastSeenKey(sessionId));
}
