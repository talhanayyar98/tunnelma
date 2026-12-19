/**
 * Every event the students logged, and what the server said about it, so that the export at the
 * end can show none was lost or stored twice, and how long each took to reach the database.
 */
import type { EventResult } from '@tunnelma/shared';

export interface Logged {
  /** Wall-clock time when the student logged it, ms since 1970. */
  at: number;
  type: string;
  studyId: string;
  /** When the batch the server stored it from was sent. */
  sentAt?: number;
}

export class Ledger {
  readonly logged = new Map<string, Logged>();
  readonly accepted = new Set<string>();
  /** Events the server refused, by type and reason: there should be none. */
  readonly rejected = new Map<string, number>();
  /** Answers to batches sent a second time on purpose: each event should come back `duplicate`. */
  resent = { duplicate: 0, accepted: 0 };
  /** Accepted events the server answered `duplicate` to on their first sending. */
  firstDuplicates = 0;

  log(eventId: string, logged: Logged): void {
    this.logged.set(eventId, logged);
  }

  /** The server's answers to one batch sent at `sentAt`; `resent` for one sent again on purpose. */
  answer(results: readonly EventResult[], resent: boolean, sentAt: number): void {
    for (const result of results) {
      const id = result.eventId ?? '';
      if (result.status === 'rejected') {
        const type = this.logged.get(id)?.type ?? '?';
        const key = `${type}: ${result.reason ?? '?'}${result.details ? ` (${result.details})` : ''}`;
        this.rejected.set(key, (this.rejected.get(key) ?? 0) + 1);
        continue;
      }
      if (resent) {
        this.resent[result.status === 'duplicate' ? 'duplicate' : 'accepted'] += 1;
        continue;
      }
      // A batch retried after a lost answer comes back as duplicates: those were stored too.
      if (result.status === 'duplicate' && !this.accepted.has(id)) this.firstDuplicates += 1;
      if (result.status === 'accepted') {
        const logged = this.logged.get(id);
        if (logged) logged.sentAt = sentAt;
      }
      this.accepted.add(id);
    }
  }
}
