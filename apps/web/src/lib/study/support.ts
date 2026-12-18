/** Editing a condition's support settings. */
import type { SupportConfig, SupportRule, SupportRuleKind } from '@tunnelma/shared';
import { DEFAULT_ESTIMATE_RULE, DEFAULT_SUPPORT } from '@tunnelma/shared';

export type RuleOf<K extends SupportRuleKind> = Extract<SupportRule, { kind: K }>;

/** Rules are kept in this order, so the same settings always look the same. */
const ORDER: SupportRuleKind[] = [
  'failed_runs',
  'idle_after_error',
  'checkin_answer',
  'estimated_state',
];

export function ruleOf<K extends SupportRuleKind>(
  support: SupportConfig,
  kind: K,
): RuleOf<K> | undefined {
  return support.rules.find((rule): rule is RuleOf<K> => rule.kind === kind);
}

/**
 * The settings a rule starts with when it is switched on: the defaults, with check-in answers
 * limited to the options the study's check-ins have.
 */
export function defaultRule<K extends SupportRuleKind>(kind: K, checkinIds: string[]): RuleOf<K> {
  const rule: SupportRule | undefined = [...DEFAULT_SUPPORT.rules, DEFAULT_ESTIMATE_RULE].find(
    (r) => r.kind === kind,
  );
  if (!rule) throw new Error(`No default for the ${kind} rule.`);
  if (rule.kind !== 'checkin_answer') return rule as RuleOf<K>;
  const itemIds = rule.itemIds.filter((id) => checkinIds.includes(id));
  return { ...rule, itemIds: itemIds.length > 0 ? itemIds : checkinIds.slice(0, 1) } as RuleOf<K>;
}

/** The support settings with a rule set, changed or (with null) removed. */
export function withRule(
  support: SupportConfig,
  kind: SupportRuleKind,
  rule: SupportRule | null,
): SupportConfig {
  const rules = support.rules.filter((r) => r.kind !== kind);
  if (rule) rules.push(rule);
  rules.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  return { ...support, rules };
}

/** General hints, written one per line. */
export function templatesOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
