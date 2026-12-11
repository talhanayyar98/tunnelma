import type { QuestionnaireAnswer, QuestionnaireItem } from './items';

export interface SubscaleScore {
  subscale: string;
  /** Mean of the answered items, reverse-scored where marked; null if none was answered. */
  mean: number | null;
  answered: number;
  items: number;
}

/**
 * Subscale means of one response. Raw NASA-TLX is the mean of its six items; technology
 * acceptance constructs are the means of their items. Unanswered items are left out of the mean.
 */
export function scoreResponse(
  items: readonly QuestionnaireItem[],
  answers: readonly QuestionnaireAnswer[],
): SubscaleScore[] {
  const byId = new Map(answers.map((a) => [a.itemId, a]));
  const groups = new Map<string, { sum: number; answered: number; items: number }>();
  for (const item of items) {
    if (item.type !== 'likert' || item.subscale === null) continue;
    const group = groups.get(item.subscale) ?? { sum: 0, answered: 0, items: 0 };
    group.items += 1;
    const value = byId.get(item.id)?.value;
    if (value !== undefined) {
      group.sum += item.reverse ? item.min + item.max - value : value;
      group.answered += 1;
    }
    groups.set(item.subscale, group);
  }
  return [...groups].map(([subscale, g]) => ({
    subscale,
    mean: g.answered > 0 ? Math.round((g.sum / g.answered) * 1000) / 1000 : null,
    answered: g.answered,
    items: g.items,
  }));
}
