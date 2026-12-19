/**
 * After the class: the study's export, compared with what the students logged. Every event the
 * server accepted must be in it once, and nothing else from the students; the server's own events
 * must not be stored twice. The export's `serverTs` also gives the delay from an event to its
 * storage.
 */
import type { Ledger } from './ledger';
import type { Summary } from './metrics';
import { summarize } from './metrics';

interface ExportedEvent {
  eventId: string;
  type: string;
  sessionId: string;
  serverTs: string;
  source: 'client' | 'server';
  pageLoadId?: string;
  seq?: number;
  payload: unknown;
}

export interface ExportCheck {
  /** Size of the export's zip file. */
  exportBytes: number;
  sessions: number;
  events: number;
  fromStudents: number;
  fromServer: number;
  /** Accepted by the server but missing from the export: should be 0. */
  lost: number;
  /** In the export from a student, though their answer was lost; retried and stored once. */
  storedWithoutAnswer: number;
  /** Student events in the export that no student logged: should be 0. */
  unknown: number;
  /** Page load and sequence numbers stored more than once: should be 0. */
  repeatedSeq: number;
  /** Server events stored twice with the same session, type and payload: should be 0. */
  repeatedServer: number;
  serverTypes: Record<string, number>;
  /** From logging the event to storing it (includes the up-to-2-s wait for the next batch). */
  loggedToStored: Summary;
  /** From sending the batch to storing the event. */
  sentToStored: Summary;
}

/**
 * Checks `events.jsonl` of one study. `offsetMs` is the server's clock minus this machine's, so
 * that delays are right when the server runs elsewhere.
 */
export function checkExport(
  jsonl: string,
  ledger: Ledger,
  studyId: string,
  offsetMs: number,
  exportBytes = 0,
): ExportCheck {
  const events = jsonl
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as ExportedEvent);
  const ids = new Set(events.map((e) => e.eventId));
  const seqs = new Set<string>();
  const serverKeys = new Set<string>();
  const serverTypes: Record<string, number> = {};
  const loggedToStored: number[] = [];
  const sentToStored: number[] = [];
  let fromStudents = 0;
  let storedWithoutAnswer = 0;
  let unknown = 0;
  let repeatedSeq = 0;
  let repeatedServer = 0;

  for (const event of events) {
    if (event.source === 'server') {
      serverTypes[event.type] = (serverTypes[event.type] ?? 0) + 1;
      const key = `${event.sessionId} ${event.type} ${JSON.stringify(event.payload)}`;
      if (serverKeys.has(key)) repeatedServer += 1;
      serverKeys.add(key);
      continue;
    }
    fromStudents += 1;
    const seqKey = `${event.sessionId} ${event.pageLoadId ?? ''} ${String(event.seq ?? '')}`;
    if (event.seq !== undefined && seqs.has(seqKey)) repeatedSeq += 1;
    seqs.add(seqKey);
    const logged = ledger.logged.get(event.eventId);
    if (!logged) {
      unknown += 1;
      continue;
    }
    if (!ledger.accepted.has(event.eventId)) storedWithoutAnswer += 1;
    const stored = Date.parse(event.serverTs) - offsetMs;
    loggedToStored.push(stored - logged.at);
    if (logged.sentAt !== undefined) sentToStored.push(stored - logged.sentAt);
  }

  let lost = 0;
  for (const id of ledger.accepted) {
    if (ledger.logged.get(id)?.studyId === studyId && !ids.has(id)) lost += 1;
  }

  return {
    exportBytes,
    sessions: new Set(events.map((e) => e.sessionId)).size,
    events: events.length,
    fromStudents,
    fromServer: events.length - fromStudents,
    lost,
    storedWithoutAnswer,
    unknown,
    repeatedSeq,
    repeatedServer,
    serverTypes: Object.fromEntries(
      Object.entries(serverTypes).sort(([a], [b]) => a.localeCompare(b)),
    ),
    loggedToStored: summarize(loggedToStored),
    sentToStored: summarize(sentToStored),
  };
}
