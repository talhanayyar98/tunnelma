/** Helpers for building questionnaires and for answering them. */
import type {
  LikertItem,
  Questionnaire,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireWhen,
} from '@tunnelma/shared';
import { QuestionnaireInput as InputSchema } from '@tunnelma/shared';

export type ItemType = QuestionnaireItem['type'];

export const ITEM_TYPES: { value: ItemType; label: string }[] = [
  { value: 'likert', label: 'Scale' },
  { value: 'choice', label: 'Choice' },
  { value: 'text', label: 'Free text' },
];

export const WHEN_LABEL: Record<QuestionnaireWhen, string> = {
  pre: 'Before a session',
  post: 'After a session',
  end: 'At the end of the study',
};

/** The first id of the form `base-N` that is not taken. */
export function freeId(taken: readonly string[], base = 'item'): string {
  const used = new Set(taken);
  let n = 1;
  while (used.has(`${base}-${String(n)}`)) n += 1;
  return `${base}-${String(n)}`;
}

export function blankItem(type: ItemType, taken: readonly string[]): QuestionnaireItem {
  const id = freeId(taken);
  switch (type) {
    case 'likert':
      return {
        type,
        id,
        text: '',
        required: true,
        min: 1,
        max: 7,
        step: 1,
        minLabel: 'Strongly disagree',
        maxLabel: 'Strongly agree',
        subscale: null,
        reverse: false,
      };
    case 'choice':
      return {
        type,
        id,
        text: '',
        required: true,
        multiple: false,
        options: [
          { id: 'option-1', label: 'Option 1' },
          { id: 'option-2', label: 'Option 2' },
        ],
      };
    case 'text':
      return { type, id, text: '', required: false, maxLength: 1_000 };
  }
}

/** The item as another type, keeping its id, its text and whether it must be answered. */
export function withType(item: QuestionnaireItem, type: ItemType): QuestionnaireItem {
  if (item.type === type) return item;
  return { ...blankItem(type, []), id: item.id, text: item.text, required: item.required };
}

/** The list with one element moved from one place to another. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item === undefined || to < 0 || to > next.length) return [...list];
  next.splice(to, 0, item);
  return next;
}

/** The editable part of a questionnaire: its settings and its current version. */
export function inputOf(questionnaire: Questionnaire): QuestionnaireInput {
  const current = questionnaire.versions.at(-1);
  return {
    title: questionnaire.title,
    when: questionnaire.when,
    sessions: questionnaire.sessions,
    instructions: current?.instructions ?? '',
    items: current?.items ?? [],
  };
}

function list(numbers: readonly number[]): string {
  const words = numbers.map(String);
  return words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
}

/** When participants see it, in words, such as "After sessions 1 and 3". */
export function shownLabel(q: Pick<QuestionnaireInput, 'when' | 'sessions'>): string {
  if (q.when === 'end') return 'Once, after the last session';
  const word = q.when === 'pre' ? 'Before' : 'After';
  if (q.sessions === null) return `${word} every session`;
  return `${word} session${q.sessions.length === 1 ? '' : 's'} ${list(q.sessions)}`;
}

const FIELD: Record<string, string> = {
  title: 'Title',
  instructions: 'Instructions',
  sessions: 'Sessions',
  items: 'Items',
};

/** What stops the questionnaire from being saved, in words; empty if nothing. */
export function inputProblems(input: QuestionnaireInput): string[] {
  const parsed = InputSchema.safeParse(input);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => {
    const [field, index, ...rest] = issue.path;
    if (field === 'items' && typeof index === 'number') {
      const text = input.items[index]?.text.trim() ?? '';
      const name = text.length > 40 ? `“${text.slice(0, 40).trimEnd()}…”` : text && `“${text}”`;
      const where = rest.length > 0 ? `(${rest.join(' ')})` : '';
      const what = [`Item ${String(index + 1)}`, name, where].filter(Boolean).join(' ');
      return `${what}: ${issue.message}`;
    }
    return `${FIELD[String(field)] ?? String(field ?? 'Questionnaire')}: ${issue.message}`;
  });
}

/** The points of a scale, from its bottom to its top. */
export function scalePoints(item: Pick<LikertItem, 'min' | 'max' | 'step'>): number[] {
  const points: number[] = [];
  for (let v = item.min; v <= item.max; v += item.step) points.push(v);
  return points;
}
