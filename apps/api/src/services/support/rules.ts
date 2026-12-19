/**
 * The support rules: from a session's task-level events, which rules have fired, and what each
 * led to. Pure, so the API and the seed's simulated sessions use the same decisions.
 *
 * Rules look only at the task on screen, from when it was last opened: runs and their test
 * results, edits (only that they happened), check-in answers, and the study model's estimates. Each piece of evidence is used
 * once: a rule looks only at events after its own last trigger. The limits then decide in time
 * order, the same way in every condition, so trigger counts can be compared across conditions:
 *
 * 1. too_early: within `graceSec` of the task opening;
 * 2. cooldown: within `cooldownSec` of the last trigger that gave (or, without support, would have
 *    given) a hint;
 * 3. task_limit: `maxPerTask` such triggers on this task already;
 * 4. logged_only without support; with scripted support the task's next hint, then the
 *    condition's general hints, then no_hint_left; with generated (llm) support always delivered,
 *    since the hint is written afterwards and falls back to a scripted or a fixed one.
 */
import type {
  EstimateSignal,
  PayloadOf,
  StudyLanguage,
  SupportConfig,
  SupportRule,
  SupportRuleKind,
  TriggerOutcome,
} from '@tunnelma/shared';
import { supportReason } from '@tunnelma/shared';

interface Picked<T extends RuleEventType, K extends keyof PayloadOf<T>> {
  type: T;
  clientMono: number;
  payload: Pick<PayloadOf<T>, K>;
}

/** The events the rules read, with only the fields they use. */
export type RuleEvent =
  | Picked<'task.open', 'taskId'>
  | Picked<'code.edit', 'taskId'>
  | Picked<'code.run', 'taskId' | 'runId' | 'status'>
  | Picked<'test.result', 'runId' | 'passed' | 'total'>
  | Picked<'checkin.response', 'outcome' | 'itemId'>
  | Picked<'state.estimate', 'taskId' | 'state' | 'probability'>
  | Picked<'support.trigger', 'rule' | 'taskId' | 'outcome'>;

export const RULE_EVENT_TYPES = [
  'task.open',
  'code.edit',
  'code.run',
  'test.result',
  'checkin.response',
  'state.estimate',
  'support.trigger',
] as const;
export type RuleEventType = (typeof RULE_EVENT_TYPES)[number];

/** A trigger the rules decided on now. */
export interface Trigger {
  rule: SupportRuleKind;
  /** Session time when the rule's condition was met. */
  at: number;
  taskId: string;
  reason: string;
  outcome: TriggerOutcome;
  /** The hint given, when delivered: the task's own or a general one, numbered from 1. */
  hint: HintRef | null;
}

export interface HintRef {
  kind: 'task' | 'template';
  index: number;
}

export interface RuleInput {
  support: SupportConfig;
  /** The session's events, in any order: at least those since the task on screen was opened, and every support.trigger. */
  events: readonly RuleEvent[];
  /** Session time now. */
  now: number;
  /** Number of scripted hints of a task in this session. */
  taskHints: (taskId: string) => number;
  /** Label of a check-in answer, for the reason. */
  answerLabel: (itemId: string) => string;
  /** Signals the study's estimates also use, such as "camera", for the estimate rule's reason. */
  estimateSignals?: readonly EstimateSignal[];
  /** The study's language, in which reasons are worded; English if not given. */
  language?: StudyLanguage;
}

/** The n-th hint (from 1) given on a task: its own hints first, then the general ones. */
export function hintAt(n: number, taskHints: number, templates: number): HintRef | null {
  if (n <= taskHints) return { kind: 'task', index: n };
  if (n - taskHints <= templates) return { kind: 'template', index: n - taskHints };
  return null;
}

interface Run {
  at: number;
  failed: boolean;
}

/** The latest of some times; -Infinity for none. */
const latest = (times: readonly number[]): number =>
  times.reduce((a, b) => (b > a ? b : a), -Infinity);

/** Only outcomes that gave, or without support would have given, a hint count for the limits. */
const counts = (outcome: TriggerOutcome): boolean =>
  outcome === 'delivered' || outcome === 'logged_only';

export function evaluate(input: RuleInput): Trigger[] {
  const { support, now } = input;
  const events = input.events
    .filter((e) => e.clientMono <= now)
    .sort((a, b) => a.clientMono - b.clientMono);
  const open = events.findLast((e) => e.type === 'task.open');
  if (!open) return [];
  const taskId = open.payload.taskId;
  const openedAt = open.clientMono;
  const segment = events.filter((e) => e.clientMono >= openedAt);

  const previous = events.flatMap((e) =>
    e.type === 'support.trigger'
      ? [
          {
            rule: e.payload.rule,
            at: e.clientMono,
            taskId: e.payload.taskId,
            outcome: e.payload.outcome,
          },
        ]
      : [],
  );
  const lastOf = (rule: SupportRuleKind): number =>
    latest(previous.filter((p) => p.rule === rule).map((p) => p.at));

  // Runs on this task, each judged once its test result is in. A run still waiting for its result
  // ends the list: what follows it is decided at a later poll.
  const results = new Map<string, { passed: number; total: number }>();
  for (const e of segment) if (e.type === 'test.result') results.set(e.payload.runId, e.payload);
  const runs: Run[] = [];
  let runsComplete = true;
  for (const e of segment) {
    if (e.type !== 'code.run' || e.payload.taskId !== taskId) continue;
    const result = results.get(e.payload.runId);
    if (e.payload.status === 'ok' && !result) {
      runsComplete = false;
      break;
    }
    const failed =
      e.payload.status !== 'ok' || !result || result.total === 0 || result.passed < result.total;
    runs.push({ at: e.clientMono, failed });
  }

  const candidates: { rule: SupportRule; at: number; answer?: string }[] = [];
  for (const rule of support.rules) {
    const after = lastOf(rule.kind);
    switch (rule.kind) {
      case 'failed_runs': {
        let window: number[] = [];
        for (const run of runs) {
          if (run.at <= after) continue;
          if (!run.failed) {
            window = [];
            continue;
          }
          window = [...window.filter((at) => at >= run.at - rule.windowSec * 1000), run.at];
          if (window.length >= rule.count) {
            candidates.push({ rule, at: run.at });
            window = [];
          }
        }
        break;
      }
      case 'idle_after_error': {
        const last = runs.at(-1);
        if (!runsComplete || !last?.failed || last.at <= after) break;
        const lastEdit = latest(
          segment
            .filter((e) => e.type === 'code.edit' && e.payload.taskId === taskId)
            .map((e) => e.clientMono),
        );
        const at = Math.max(last.at, lastEdit) + rule.idleSec * 1000;
        if (at <= now) candidates.push({ rule, at });
        break;
      }
      case 'checkin_answer': {
        for (const e of segment) {
          if (
            e.type === 'checkin.response' &&
            e.clientMono > after &&
            e.payload.outcome === 'answered' &&
            e.payload.itemId !== undefined &&
            rule.itemIds.includes(e.payload.itemId)
          ) {
            candidates.push({
              rule,
              at: e.clientMono,
              answer: input.answerLabel(e.payload.itemId),
            });
          }
        }
        break;
      }
      case 'estimated_state': {
        // Estimates in a row at or above the threshold; an unknown estimate neither counts nor
        // breaks the row, a confident "not struggling" does.
        let row = 0;
        for (const e of segment) {
          if (e.type !== 'state.estimate' || e.payload.taskId !== taskId || e.clientMono <= after) {
            continue;
          }
          if (e.payload.state === 'unknown' || e.payload.probability === undefined) continue;
          row = e.payload.probability >= rule.minProbability ? row + 1 : 0;
          if (row >= rule.inARow) {
            candidates.push({ rule, at: e.clientMono });
            row = 0;
          }
        }
        break;
      }
    }
  }

  const counted = previous.filter((p) => counts(p.outcome));
  const triggers: Trigger[] = [];
  for (const c of candidates.sort((a, b) => a.at - b.at)) {
    const onTask = counted.filter((p) => p.taskId === taskId);
    const lastCounted = latest(counted.map((p) => p.at));
    let outcome: TriggerOutcome;
    let hint: HintRef | null = null;
    if (c.at - openedAt < support.graceSec * 1000) outcome = 'too_early';
    else if (c.at - lastCounted < support.cooldownSec * 1000) outcome = 'cooldown';
    else if (onTask.length >= support.maxPerTask) outcome = 'task_limit';
    else if (support.type === 'none') outcome = 'logged_only';
    else if (support.type === 'llm') outcome = 'delivered';
    else {
      const given = onTask.filter((p) => p.outcome === 'delivered').length;
      hint = hintAt(given + 1, input.taskHints(taskId), support.templates.length);
      outcome = hint ? 'delivered' : 'no_hint_left';
    }
    triggers.push({
      rule: c.rule.kind,
      at: c.at,
      taskId,
      reason: supportReason(c.rule, c.answer, input.estimateSignals, input.language),
      outcome,
      hint,
    });
    if (counts(outcome)) counted.push({ rule: c.rule.kind, at: c.at, taskId, outcome });
  }
  return triggers;
}
