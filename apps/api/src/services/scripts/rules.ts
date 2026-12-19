/**
 * The collaboration scripts' rules: when a script fires, and what follows. Pure, so the live
 * rooms and the seed's simulated pairs make the same decisions.
 *
 * As with the support rules, the limits decide the same way in every group condition, so trigger
 * counts can be compared: a trigger within the script's cooldown of its last counted trigger is
 * `cooldown`; otherwise it is `delivered` where students see the script, and `logged_only` where
 * they do not. Each piece of evidence is used once: turn-taking looks only at typing after its own
 * last trigger.
 *
 * The scripts read runs and how much each member typed, never typing timing or mouse movement.
 */
import type {
  CollaborationConfig,
  ScriptKind,
  ScriptOutcome,
  StudyLanguage,
} from '@tunnelma/shared';
import { scriptReason } from '@tunnelma/shared';

export interface ScriptDecision {
  script: ScriptKind;
  outcome: ScriptOutcome;
  reason: string;
  /** turn_taking: each member's share of the characters typed in the window. */
  shares?: { participantId: string; share: number }[];
}

/** What the rules need to remember between decisions (times in ms). */
export interface ScriptMemory {
  /** The last trigger per script that showed, or would have shown, a prompt. */
  lastCounted: Partial<Record<ScriptKind, number>>;
  /** The last trigger per script, whatever its outcome. */
  lastTrigger: Partial<Record<ScriptKind, number>>;
}

export function emptyMemory(): ScriptMemory {
  return { lastCounted: {}, lastTrigger: {} };
}

/** Characters one member typed (inserted) in one recorded edit. */
export interface Typed {
  at: number;
  participantId: string;
  chars: number;
}

/** Only outcomes that showed, or would have shown, a prompt start a cooldown. */
export function counts(outcome: ScriptOutcome): boolean {
  return outcome === 'delivered' || outcome === 'logged_only';
}

/** The memory after a trigger at `at`. */
export function remember(memory: ScriptMemory, decision: ScriptDecision, at: number): ScriptMemory {
  return {
    lastTrigger: { ...memory.lastTrigger, [decision.script]: at },
    lastCounted: counts(decision.outcome)
      ? { ...memory.lastCounted, [decision.script]: at }
      : memory.lastCounted,
  };
}

function outcome(
  script: ScriptKind,
  cooldownSec: number,
  show: boolean,
  memory: ScriptMemory,
  now: number,
): ScriptOutcome {
  const last = memory.lastCounted[script];
  if (last !== undefined && now - last < cooldownSec * 1000) return 'cooldown';
  return show ? 'delivered' : 'logged_only';
}

/** A member pressed Run. */
export function explainBeforeRun(
  config: CollaborationConfig,
  memory: ScriptMemory,
  now: number,
  language: StudyLanguage = 'en',
): ScriptDecision {
  const { show, cooldownSec } = config.explainBeforeRun;
  return {
    script: 'explain_before_run',
    outcome: outcome('explain_before_run', cooldownSec, show, memory, now),
    reason: scriptReason('explain_before_run', config, {}, language),
  };
}

/** Rounds a share to three decimals, as stored. */
const share3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Has one member typed more than the condition's share of the group's characters in the window,
 * with at least the minimum typed? `members`: the members still working, in joining order; only
 * groups with two or more are checked. Returns null if the script does not fire.
 */
export function turnTaking(
  config: CollaborationConfig,
  memory: ScriptMemory,
  typed: readonly Typed[],
  members: readonly string[],
  now: number,
  language: StudyLanguage = 'en',
): ScriptDecision | null {
  if (members.length < 2) return null;
  const rule = config.turnTaking;
  const from = Math.max(now - rule.windowSec * 1000, memory.lastTrigger.turn_taking ?? -Infinity);
  const byMember = new Map(members.map((m) => [m, 0]));
  let total = 0;
  for (const t of typed) {
    if (t.at <= from || t.at > now || !byMember.has(t.participantId)) continue;
    byMember.set(t.participantId, (byMember.get(t.participantId) ?? 0) + t.chars);
    total += t.chars;
  }
  if (total < rule.minChars) return null;
  const shares = [...byMember].map(([participantId, chars]) => ({
    participantId,
    share: share3(chars / total),
  }));
  const top = Math.max(...shares.map((s) => s.share));
  if (top <= rule.share) return null;
  return {
    script: 'turn_taking',
    outcome: outcome('turn_taking', rule.cooldownSec, rule.show, memory, now),
    reason: scriptReason('turn_taking', config, { share: top }, language),
    shares,
  };
}

/** The next driver: the member after the current one, in joining order. */
export function nextDriver(order: readonly string[], current: string | null): string | null {
  if (order.length === 0) return null;
  const at = current === null ? -1 : order.indexOf(current);
  return order[(at + 1) % order.length] ?? null;
}

/** Is a role swap due, after this much time with at least one member connected? */
export function roleSwapDue(config: CollaborationConfig, connectedMs: number): boolean {
  return config.roleSwap.on && connectedMs >= config.roleSwap.everyMin * 60_000;
}
