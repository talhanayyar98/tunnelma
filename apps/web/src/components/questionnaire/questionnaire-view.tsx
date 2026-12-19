'use client';

import type {
  AnswerProblem,
  ChoiceItem,
  LikertItem,
  QuestionnaireAnswer,
  QuestionnaireForm,
  QuestionnaireItem,
  TextItem,
} from '@tunnelma/shared';
import { checkAnswers } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import type { Dictionary } from '../../i18n/language';
import { scalePoints } from '../../lib/questionnaire';
import { Markdown } from '../markdown';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/spinner';

/** A problem with an answer, in the page's language. */
function problemText(
  problem: AnswerProblem,
  items: readonly QuestionnaireItem[],
  t: Dictionary,
): string {
  if (problem.code !== 'too_long') return t.questionnaire.problems[problem.code];
  const item = items.find((i) => i.id === problem.itemId);
  return item?.type === 'text'
    ? t.questionnaire.problems.too_long(item.maxLength)
    : problem.problem;
}

/** Scales with more points than this show ticks instead of numbers, as NASA-TLX does. */
const NUMBERED_POINTS = 11;

/**
 * One questionnaire as participants answer it. Researchers see the same view as a preview, with
 * sending turned off.
 */
export function QuestionnaireView({
  form,
  eyebrow,
  busy = false,
  error = null,
  problems = [],
  preview = false,
  onSubmit,
}: {
  form: Pick<QuestionnaireForm, 'title' | 'instructions' | 'items'>;
  /** Above the title, such as "After session 1 · 1 of 2". */
  eyebrow: string;
  busy?: boolean;
  error?: string | null;
  /** Problems the server found with the answers. */
  problems?: readonly AnswerProblem[];
  preview?: boolean;
  onSubmit?: (answers: QuestionnaireAnswer[]) => void;
}): ReactNode {
  const t = useT();
  const [answers, setAnswers] = useState<Record<string, QuestionnaireAnswer>>({});
  const [local, setLocal] = useState<AnswerProblem[]>([]);
  const all = [...local, ...problems.filter((p) => !local.some((l) => l.itemId === p.itemId))];
  const problemOf = (id: string): string | undefined => {
    const found = all.find((p) => p.itemId === id);
    return found && problemText(found, form.items, t);
  };

  const answer = (value: QuestionnaireAnswer): void => {
    setAnswers((current) => ({ ...current, [value.itemId]: value }));
    setLocal((current) => current.filter((p) => p.itemId !== value.itemId));
  };

  const send = (): void => {
    const list = Object.values(answers);
    const found = checkAnswers(form.items, list);
    setLocal(found);
    if (found.length > 0) {
      document.getElementById(`q-${found[0]?.itemId ?? ''}`)?.focus();
      return;
    }
    onSubmit?.(list);
  };

  return (
    <form
      className="card questionnaire"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!preview && !busy) send();
      }}
    >
      <header>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{form.title}</h1>
        {form.instructions.trim() && (
          <div className="questionnaire-instructions">
            <Markdown>{form.instructions}</Markdown>
          </div>
        )}
        {form.items.some((i) => i.required) && (
          <p className="muted small">
            {t.questionnaire.requiredBefore} <span className="required-mark">*</span>{' '}
            {t.questionnaire.requiredAfter}
          </p>
        )}
      </header>
      <ol className="q-items">
        {form.items.map((item) => (
          <li key={item.id}>
            <Item
              item={item}
              answer={answers[item.id]}
              problem={problemOf(item.id)}
              onAnswer={answer}
            />
          </li>
        ))}
      </ol>
      {all.length > 0 && <Alert tone="error">{t.questionnaire.attention(all.length)}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      {!preview && (
        <button type="submit" className="primary large block" disabled={busy}>
          {busy ? <Spinner /> : null} {busy ? t.common.sending : t.common.send}
          {!busy && <Icon name="arrow-right" />}
        </button>
      )}
    </form>
  );
}

function Item({
  item,
  answer,
  problem,
  onAnswer,
}: {
  item: QuestionnaireItem;
  answer: QuestionnaireAnswer | undefined;
  problem: string | undefined;
  onAnswer: (answer: QuestionnaireAnswer) => void;
}): ReactNode {
  const t = useT();
  const id = `q-${item.id}`;
  const legend = (
    <legend id={`${id}-label`}>
      {item.text}
      {item.required && (
        <>
          {' '}
          <span className="required-mark" aria-hidden="true">
            *
          </span>
          <span className="visually-hidden"> ({t.questionnaire.required})</span>
        </>
      )}
    </legend>
  );
  const note = problem && (
    <p className="field-error" id={`${id}-problem`}>
      <Icon name="alert" size={14} /> {problem}
    </p>
  );
  const describedBy = problem ? `${id}-problem` : undefined;

  if (item.type === 'text') {
    return (
      <TextAnswer
        item={item}
        id={id}
        legend={legend}
        note={note}
        describedBy={describedBy}
        value={answer?.text ?? ''}
        onChange={(text) => {
          onAnswer({ itemId: item.id, text });
        }}
      />
    );
  }
  return (
    <fieldset
      className="q-item"
      data-invalid={problem ? true : undefined}
      aria-describedby={describedBy}
      // Focused when the item needs an answer, so the participant sees where.
      id={id}
      tabIndex={-1}
    >
      {legend}
      {item.type === 'likert' ? (
        <Scale
          item={item}
          value={answer?.value}
          onChange={(value) => {
            onAnswer({ itemId: item.id, value });
          }}
        />
      ) : (
        <Choices
          item={item}
          chosen={answer?.choices ?? []}
          onChange={(choices) => {
            onAnswer({ itemId: item.id, choices });
          }}
        />
      )}
      {note}
    </fieldset>
  );
}

function Scale({
  item,
  value,
  onChange,
}: {
  item: LikertItem;
  value: number | undefined;
  onChange: (value: number) => void;
}): ReactNode {
  const points = scalePoints(item);
  const numbered = points.length <= NUMBERED_POINTS;
  return (
    <div className="q-scale" data-numbered={numbered}>
      <div
        className="q-points"
        style={{ gridTemplateColumns: `repeat(${String(points.length)}, 1fr)` }}
      >
        {points.map((point) => (
          <label key={point} className="q-point" title={String(point)}>
            <input
              type="radio"
              name={item.id}
              value={point}
              checked={value === point}
              aria-label={`${String(point)}${point === item.min && item.minLabel ? `, ${item.minLabel}` : ''}${point === item.max && item.maxLabel ? `, ${item.maxLabel}` : ''}`}
              onChange={() => {
                onChange(point);
              }}
            />
            {numbered && <span aria-hidden="true">{point}</span>}
          </label>
        ))}
      </div>
      {(item.minLabel || item.maxLabel) && (
        <div className="q-ends" aria-hidden="true">
          <span>{item.minLabel}</span>
          <span>{item.maxLabel}</span>
        </div>
      )}
    </div>
  );
}

function Choices({
  item,
  chosen,
  onChange,
}: {
  item: ChoiceItem;
  chosen: readonly string[];
  onChange: (choices: string[]) => void;
}): ReactNode {
  const t = useT();
  return (
    <div className="q-options">
      {item.options.map((option) => (
        <label key={option.id} className="q-option">
          <input
            type={item.multiple ? 'checkbox' : 'radio'}
            name={item.id}
            value={option.id}
            checked={chosen.includes(option.id)}
            onChange={(e) => {
              if (!item.multiple) onChange([option.id]);
              else if (e.target.checked) onChange([...chosen, option.id]);
              else onChange(chosen.filter((c) => c !== option.id));
            }}
          />
          {option.label}
        </label>
      ))}
      {item.multiple && <p className="muted small">{t.questionnaire.chooseAll}</p>}
    </div>
  );
}

function TextAnswer({
  item,
  id,
  legend,
  note,
  describedBy,
  value,
  onChange,
}: {
  item: TextItem;
  id: string;
  legend: ReactNode;
  note: ReactNode;
  describedBy: string | undefined;
  value: string;
  onChange: (text: string) => void;
}): ReactNode {
  return (
    <fieldset className="q-item">
      {legend}
      <textarea
        id={id}
        rows={Math.min(8, Math.max(3, Math.ceil(item.maxLength / 300)))}
        maxLength={item.maxLength}
        value={value}
        aria-labelledby={`${id}-label`}
        aria-describedby={describedBy}
        aria-invalid={note ? true : undefined}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      <p className="muted small q-count">
        {value.length} / {item.maxLength}
      </p>
      {note}
    </fieldset>
  );
}
