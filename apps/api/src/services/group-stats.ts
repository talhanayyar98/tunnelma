/**
 * What each member of a group did, from the members' events: characters typed and deleted in the
 * shared code, runs and failed runs, chat messages, time as driver and prompts seen, with each
 * member's share of the group's total. The group page and `group_members.csv` both use it.
 */
import type { MemberSummary, PayloadOf } from '@tunnelma/shared';

/** The fields of an event the summary reads. */
export interface StatEvent {
  participantId: string;
  /** The event type; types the summary does not count are skipped. */
  type: string;
  /** For role swaps: when the server made the trigger. */
  clientTs: string;
  payload: unknown;
}

type Counts = Omit<MemberSummary, 'participantId' | 'shares'>;

const zero = (): Counts => ({
  charsTyped: 0,
  charsDeleted: 0,
  runs: 0,
  failedRuns: 0,
  chatMessages: 0,
  driverMinutes: 0,
  promptsShown: 0,
});

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

const share = (value: number, total: number): number | null =>
  total > 0 ? round3(value / total) : null;

/**
 * The summary of each member in `members` (those whose data is kept), in that order. `end`: when
 * the group ended, or now for an active group; the last driver drives until then.
 */
export function groupSummary(
  members: readonly string[],
  events: readonly StatEvent[],
  end: Date,
): MemberSummary[] {
  const counts = new Map(members.map((id) => [id, zero()]));
  const runs: { participantId: string; runId: string; ok: boolean }[] = [];
  const results = new Map<string, { passed: number; total: number }>();
  const swaps = new Map<string, { at: number; driverId: string }>();

  for (const e of events) {
    const c = counts.get(e.participantId);
    switch (e.type) {
      case 'code.edit': {
        if (!c) break;
        for (const change of (e.payload as PayloadOf<'code.edit'>).changes) {
          c.charsTyped += change.inserted.length;
          c.charsDeleted += change.deleted;
        }
        break;
      }
      case 'code.run': {
        const run = e.payload as PayloadOf<'code.run'>;
        runs.push({ participantId: e.participantId, runId: run.runId, ok: run.status === 'ok' });
        break;
      }
      case 'test.result': {
        const result = e.payload as PayloadOf<'test.result'>;
        results.set(result.runId, { passed: result.passed, total: result.total });
        break;
      }
      case 'chat.message':
        if (c) c.chatMessages += 1;
        break;
      case 'script.shown':
        if (c) c.promptsShown += 1;
        break;
      case 'script.trigger': {
        // Stored once per member: one swap per triggerId.
        const trigger = e.payload as PayloadOf<'script.trigger'>;
        if (trigger.script === 'role_swap' && trigger.driverId !== undefined) {
          swaps.set(trigger.triggerId, { at: Date.parse(e.clientTs), driverId: trigger.driverId });
        }
        break;
      }
      default:
        break;
    }
  }

  for (const run of runs) {
    const c = counts.get(run.participantId);
    if (!c) continue;
    c.runs += 1;
    const result = results.get(run.runId);
    if (!run.ok || !result || result.total === 0 || result.passed < result.total) c.failedRuns += 1;
  }

  const ordered = [...swaps.values()].sort((a, b) => a.at - b.at);
  for (const [i, swap] of ordered.entries()) {
    const c = counts.get(swap.driverId);
    const until = Math.max(swap.at, ordered[i + 1]?.at ?? end.getTime());
    if (c) c.driverMinutes += (until - swap.at) / 60_000;
  }

  const all = [...counts.values()];
  const total = (key: keyof Counts): number => all.reduce((n, c) => n + c[key], 0);
  const totals = {
    typed: total('charsTyped'),
    deleted: total('charsDeleted'),
    runs: total('runs'),
    failedRuns: total('failedRuns'),
    chatMessages: total('chatMessages'),
    driver: total('driverMinutes'),
  };
  return members.map((participantId) => {
    const c = counts.get(participantId) ?? zero();
    return {
      participantId,
      ...c,
      driverMinutes: round3(c.driverMinutes),
      shares: {
        typed: share(c.charsTyped, totals.typed),
        deleted: share(c.charsDeleted, totals.deleted),
        runs: share(c.runs, totals.runs),
        failedRuns: share(c.failedRuns, totals.failedRuns),
        chatMessages: share(c.chatMessages, totals.chatMessages),
        driver: share(c.driverMinutes, totals.driver),
      },
    };
  });
}
