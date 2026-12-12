/**
 * Adds the support system to a simulated session: the browser's poll every 5 s while the page is
 * visible and online (apps/web/src/lib/study/support-poll.ts), the server's rules
 * (src/services/support/rules.ts, the same module the API uses), the hints it gives and what the
 * participant does with them. The participant's work does not react to hints: the session is
 * simulated first and support is laid over it.
 */
import type { CheckinConfig, SupportConfig } from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';

import type { SessionDoc } from '../../src/db';
import { triggerIds } from '../../src/services/support/engine';
import type { RuleEvent } from '../../src/services/support/rules';
import { evaluate, hintAt } from '../../src/services/support/rules';
import type { Random } from './random';
import type { Profile, SimResult, Timed } from './simulate';

const POLL_MS = 5_000;

export interface SupportInput {
  sim: SimResult;
  support: SupportConfig;
  tasks: readonly TaskSource[];
  checkins: CheckinConfig;
  session: Pick<SessionDoc, '_id' | 'startedAt'>;
  profile: Profile;
  random: Random;
}

export interface SupportResult {
  /** The session's events with the support events added, in time order. */
  events: Timed[];
  triggers: number;
  hints: number;
}

/** Times when the page could poll: loaded, visible, online, and the session not over. */
function pollTimes(sim: SimResult): number[] {
  const end =
    sim.events.find((e) => e.type === 'session.end')?.at ?? sim.events.at(-1)?.at ?? -Infinity;
  const changes = sim.events.flatMap((e) =>
    e.type === 'page.state' ? [{ at: e.at, state: e.payload.state }] : [],
  );
  const times: number[] = [];
  for (const [i, load] of sim.loads.entries()) {
    const nextLoad = sim.loads[i + 1] ?? Infinity;
    let visible = true;
    let online = true;
    let c = 0;
    for (let t = load + POLL_MS; t < Math.min(nextLoad, end); t += POLL_MS) {
      for (; c < changes.length && (changes[c]?.at ?? Infinity) <= t; c += 1) {
        const change = changes[c];
        if (!change || change.at < load) continue;
        if (change.state === 'hidden' || change.state === 'pagehide') visible = false;
        if (change.state === 'visible') visible = true;
        if (change.state === 'offline') online = false;
        if (change.state === 'online') online = true;
      }
      if (visible && online) times.push(t);
    }
  }
  return times;
}

function ruleEvent(e: Timed): RuleEvent | null {
  switch (e.type) {
    case 'task.open':
    case 'code.edit':
      return { type: e.type, clientMono: e.at, payload: { taskId: e.payload.taskId } };
    case 'code.run':
      return { type: e.type, clientMono: e.at, payload: e.payload };
    case 'test.result':
      return { type: e.type, clientMono: e.at, payload: e.payload };
    case 'checkin.response':
      return { type: e.type, clientMono: e.at, payload: e.payload };
    default:
      return null;
  }
}

export function addSupport(input: SupportInput): SupportResult {
  const { sim, support, random } = input;
  const byId = new Map(input.tasks.map((t) => [t.id, t]));
  const labels = new Map(input.checkins.items.map((item) => [item.id, item.label]));
  const work = sim.events.flatMap((e) => {
    const r = ruleEvent(e);
    return r ? [r] : [];
  });
  const opens = sim.events.filter((e) => e.type === 'task.open').map((e) => e.at);
  const end = sim.events.find((e) => e.type === 'session.end')?.at ?? null;
  const last = sim.events.at(-1)?.at ?? 0;

  const added: Timed[] = [];
  const stored: RuleEvent[] = [];
  let next = 0;
  let segment: RuleEvent[] = [];
  let hints = 0;
  for (const poll of pollTimes(sim)) {
    // The logger flushes before each poll, so the server has every event up to now.
    for (; next < work.length && (work[next]?.clientMono ?? Infinity) <= poll; next += 1) {
      const e = work[next];
      if (!e) continue;
      if (e.type === 'task.open') segment = [e];
      else segment.push(e);
    }
    const open = segment[0];
    if (open?.type !== 'task.open') continue;
    const taskId = open.payload.taskId;
    const decided = evaluate({
      support,
      events: [...segment, ...stored],
      now: poll,
      taskHints: (id) => byId.get(id)?.hints.length ?? 0,
      answerLabel: (id) => labels.get(id) ?? id,
    });
    const given = stored.filter(
      (s) =>
        s.type === 'support.trigger' &&
        s.payload.taskId === taskId &&
        s.payload.outcome === 'delivered',
    ).length;
    const received = poll + sim.rttMs / 2;
    for (const [i, t] of decided.entries()) {
      const { triggerId, hintId } = triggerIds(input.session, t.rule, t.at);
      const delivered = t.outcome === 'delivered';
      added.push({
        at: t.at,
        type: 'support.trigger',
        payload: {
          triggerId,
          rule: t.rule,
          reason: t.reason,
          taskId: t.taskId,
          outcome: t.outcome,
          ...(delivered && { hintId }),
        },
        serverAt: received,
      });
      stored.push({
        type: 'support.trigger',
        clientMono: t.at,
        payload: { rule: t.rule, taskId: t.taskId, outcome: t.outcome },
      });
      if (!delivered) continue;
      const ref = hintAt(
        given + decided.slice(0, i + 1).filter((d) => d.outcome === 'delivered').length,
        byId.get(taskId)?.hints.length ?? 0,
        support.templates.length,
      );
      const text =
        ref?.kind === 'task'
          ? byId.get(taskId)?.hints[ref.index - 1]
          : support.templates[(ref?.index ?? 0) - 1];
      if (!ref || text === undefined) continue;
      const shownAt = poll + sim.rttMs + random.between(5, 40);
      added.push({
        at: shownAt,
        type: 'hint.shown',
        payload: {
          hintId,
          triggerId,
          taskId,
          kind: ref.kind,
          hintIndex: ref.index,
          text,
          why: t.reason,
        },
      });
      hints += 1;
      added.push(...react(hintId, ref.kind, shownAt, input.profile, { opens, end, last }, random));
    }
  }
  return {
    events: [...sim.events, ...added].sort((a, b) => a.at - b.at),
    triggers: stored.length,
    hints,
  };
}

/** Rating and closing a hint, or leaving it open until the task changes or the session ends. */
function react(
  hintId: string,
  kind: 'task' | 'template',
  shownAt: number,
  profile: Profile,
  session: { opens: readonly number[]; end: number | null; last: number },
  random: Random,
): Timed[] {
  const nextOpen = session.opens.find((at) => at > shownAt);
  // A hint still open when the tab closes for good stays open.
  const forced =
    nextOpen !== undefined
      ? { at: nextOpen - 0.5, reason: 'task_changed' as const }
      : session.end !== null
        ? { at: session.end - 0.5, reason: 'session_end' as const }
        : { at: session.last, reason: null };
  const out: Timed[] = [];
  let t = shownAt;
  if (random.chance(0.65)) {
    t += random.between(4_000, 25_000);
    const helpful = (kind === 'task' ? 0.7 : 0.45) + (profile === 'struggling' ? 0.1 : 0);
    if (t < forced.at) {
      out.push({
        at: t,
        type: 'hint.rated',
        payload: { hintId, rating: random.chance(helpful) ? 'helpful' : 'not_helpful' },
      });
    }
  }
  const dismissAt = random.chance(0.55) ? t + random.between(8_000, 60_000) : Infinity;
  if (forced.at <= dismissAt) {
    if (forced.reason) {
      out.push({ at: forced.at, type: 'hint.closed', payload: { hintId, reason: forced.reason } });
    }
  } else if (dismissAt < Infinity) {
    out.push({ at: dismissAt, type: 'hint.closed', payload: { hintId, reason: 'dismissed' } });
  }
  return out;
}
