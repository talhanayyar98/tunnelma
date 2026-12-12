'use client';

import type {
  ChoiceItem,
  LikertItem,
  Questionnaire,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireWhen,
} from '@tunnelma/shared';
import { QuestionnaireResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, problemText } from '../../../lib/api';
import type { ItemType } from '../../../lib/questionnaire';
import {
  blankItem,
  freeId,
  inputOf,
  inputProblems,
  ITEM_TYPES,
  moved,
  WHEN_LABEL,
  withType,
} from '../../../lib/questionnaire';
import { QuestionnaireView } from '../../questionnaire/questionnaire-view';
import { Alert } from '../../ui/alert';
import { Icon } from '../../ui/icons';
import { Spinner } from '../../ui/spinner';
import { useToast } from '../../ui/toast';
import { NumberField, Section } from './form-parts';
import { useStudy } from './study-frame';

const MAX_ITEMS = 100;

/** Edits a saved questionnaire, or a new one (`questionnaire` null) until it is first saved. */
export function QuestionnaireEditor({
  questionnaire,
  initial,
  sessionCount,
  onSaved,
  onCancel,
}: {
  questionnaire: Questionnaire | null;
  /** The starting point of a new questionnaire, such as a template. */
  initial?: QuestionnaireInput;
  sessionCount: number;
  onSaved: () => void;
  onCancel: () => void;
}): ReactNode {
  const toast = useToast();
  const { study } = useStudy();
  const start = questionnaire ? inputOf(questionnaire) : initial;
  const [draft, setDraft] = useState<QuestionnaireInput>(
    () => start ?? { title: '', when: 'post', sessions: null, instructions: '', items: [] },
  );
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const ids = draft.items.map((i) => i.id);

  const change = (next: QuestionnaireInput): void => {
    setDraft(next);
    setProblems([]);
  };
  const setItem = (index: number, item: QuestionnaireItem): void => {
    change({ ...draft, items: draft.items.map((it, i) => (i === index ? item : it)) });
  };

  const save = async (): Promise<void> => {
    const found = inputProblems(draft);
    setProblems(found);
    if (found.length > 0 || saving) return;
    setSaving(true);
    try {
      await api(
        questionnaire
          ? `/questionnaires/${questionnaire.id}`
          : `/studies/${study.id}/questionnaires`,
        { method: questionnaire ? 'PUT' : 'POST', body: draft, schema: QuestionnaireResponse },
      );
      toast(`${draft.title} saved`);
      onSaved();
    } catch (e) {
      setProblems([problemText(e)]);
    } finally {
      setSaving(false);
    }
  };

  const chosen = draft.sessions ?? [];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Section
        icon="list"
        title={questionnaire ? `Edit: ${questionnaire.title}` : 'New questionnaire'}
        hint="Participants answer it in the order of the items. Item ids name the answer columns in the exported data."
        actions={
          <button
            type="button"
            className="ghost small"
            aria-pressed={preview}
            onClick={() => {
              setPreview(!preview);
            }}
          >
            <Icon name="eye" size={16} /> {preview ? 'Back to editing' : 'Preview'}
          </button>
        }
      >
        {preview ? (
          <div className="questionnaire-preview">
            <QuestionnaireView
              form={draft}
              eyebrow={`Preview · ${WHEN_LABEL[draft.when]}`}
              preview
            />
          </div>
        ) : (
          <fieldset disabled={saving} className="section-body">
            <div className="row">
              <label className="grow">
                Title
                <input
                  required
                  maxLength={200}
                  value={draft.title}
                  onChange={(e) => {
                    change({ ...draft, title: e.target.value });
                  }}
                />
              </label>
              <label>
                Asked
                <select
                  value={draft.when}
                  onChange={(e) => {
                    const when = e.target.value as QuestionnaireWhen;
                    change({ ...draft, when, sessions: when === 'end' ? null : draft.sessions });
                  }}
                >
                  {(Object.keys(WHEN_LABEL) as QuestionnaireWhen[]).map((w) => (
                    <option key={w} value={w}>
                      {WHEN_LABEL[w]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {draft.when !== 'end' && sessionCount > 1 && (
              <fieldset className="subsection">
                <legend className="subsection-title">In which sessions</legend>
                <div className="row">
                  <label className="check">
                    <input
                      type="radio"
                      name="sessions"
                      checked={draft.sessions === null}
                      onChange={() => {
                        change({ ...draft, sessions: null });
                      }}
                    />
                    <span>Every session</span>
                  </label>
                  <label className="check">
                    <input
                      type="radio"
                      name="sessions"
                      checked={draft.sessions !== null}
                      onChange={() => {
                        change({ ...draft, sessions: [1] });
                      }}
                    />
                    <span>Only these:</span>
                  </label>
                  {draft.sessions !== null &&
                    Array.from({ length: sessionCount }, (_, i) => i + 1).map((n) => (
                      <label key={n} className="check">
                        <input
                          type="checkbox"
                          checked={chosen.includes(n)}
                          onChange={(e) => {
                            const sessions = e.target.checked
                              ? [...chosen, n].sort((a, b) => a - b)
                              : chosen.filter((c) => c !== n);
                            change({ ...draft, sessions });
                          }}
                        />
                        <span>{n}</span>
                      </label>
                    ))}
                </div>
              </fieldset>
            )}
            {draft.when === 'end' && (
              <p className="field-hint">
                Asked once, after the participant finishes the last session.
              </p>
            )}
            <label>
              Instructions (Markdown, shown above the items)
              <textarea
                rows={3}
                maxLength={5_000}
                value={draft.instructions}
                onChange={(e) => {
                  change({ ...draft, instructions: e.target.value });
                }}
              />
            </label>

            <ol className="item-editors">
              {draft.items.map((item, index) => (
                <li key={index}>
                  <ItemEditor
                    item={item}
                    index={index}
                    count={draft.items.length}
                    takenIds={ids.filter((_, i) => i !== index)}
                    onChange={(next) => {
                      setItem(index, next);
                    }}
                    onMove={(to) => {
                      change({ ...draft, items: moved(draft.items, index, to) });
                    }}
                    onRemove={() => {
                      change({ ...draft, items: draft.items.filter((_, i) => i !== index) });
                    }}
                  />
                </li>
              ))}
            </ol>
            <div className="actions">
              {ITEM_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  className="small"
                  disabled={draft.items.length >= MAX_ITEMS}
                  onClick={() => {
                    change({ ...draft, items: [...draft.items, blankItem(t.value, ids)] });
                  }}
                >
                  <Icon name="plus" size={16} /> {t.label}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {problems.length > 0 && (
          <Alert tone="error">
            {problems.length === 1 ? (
              problems[0]
            ) : (
              <ul className="problem-list">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </Alert>
        )}
        <div className="save-bar" data-dirty="true">
          <span className="save-state muted small">
            {questionnaire
              ? `Version ${String(questionnaire.versions.at(-1)?.version ?? 1)}`
              : 'Not saved yet'}
          </span>
          <button type="button" className="ghost" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving}>
            {saving && <Spinner />}
            {saving ? 'Saving…' : 'Save questionnaire'}
          </button>
        </div>
      </Section>
    </form>
  );
}

function ItemEditor({
  item,
  index,
  count,
  takenIds,
  onChange,
  onMove,
  onRemove,
}: {
  item: QuestionnaireItem;
  index: number;
  count: number;
  takenIds: readonly string[];
  onChange: (item: QuestionnaireItem) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}): ReactNode {
  const duplicate = takenIds.includes(item.id);
  return (
    <fieldset className="item-editor" data-testid="item-editor">
      <legend className="visually-hidden">Item {index + 1}</legend>
      <div className="item-editor-head">
        <strong aria-hidden="true">{index + 1}.</strong>
        <select
          aria-label="Item type"
          value={item.type}
          onChange={(e) => {
            onChange(withType(item, e.target.value as ItemType));
          }}
        >
          {ITEM_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <label className="check">
          <input
            type="checkbox"
            checked={item.required}
            onChange={(e) => {
              onChange({ ...item, required: e.target.checked });
            }}
          />
          <span>Required</span>
        </label>
        <span className="item-editor-tools">
          <button
            type="button"
            className="ghost icon-only small"
            aria-label="Move up"
            disabled={index === 0}
            onClick={() => {
              onMove(index - 1);
            }}
          >
            <Icon name="arrow-up" size={16} />
          </button>
          <button
            type="button"
            className="ghost icon-only small"
            aria-label="Move down"
            disabled={index === count - 1}
            onClick={() => {
              onMove(index + 1);
            }}
          >
            <Icon name="arrow-down" size={16} />
          </button>
          <button
            type="button"
            className="ghost icon-only small danger-text"
            aria-label="Remove item"
            disabled={count === 1}
            onClick={onRemove}
          >
            <Icon name="trash" size={16} />
          </button>
        </span>
      </div>
      <div className="row">
        <label className="grow">
          Question or statement
          <textarea
            rows={2}
            maxLength={1_000}
            value={item.text}
            onChange={(e) => {
              onChange({ ...item, text: e.target.value });
            }}
          />
        </label>
        <label className="item-id">
          Id
          <input
            value={item.id}
            maxLength={64}
            aria-invalid={duplicate ? true : undefined}
            onChange={(e) => {
              onChange({ ...item, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') });
            }}
          />
          {duplicate && <span className="field-error">Another item has this id.</span>}
        </label>
      </div>
      {item.type === 'likert' && <ScaleFields item={item} onChange={onChange} />}
      {item.type === 'choice' && <ChoiceFields item={item} onChange={onChange} />}
      {item.type === 'text' && (
        <div className="row">
          <NumberField
            label="Longest answer (characters)"
            min={1}
            max={5_000}
            value={item.maxLength}
            onChange={(maxLength) => {
              onChange({ ...item, maxLength });
            }}
          />
        </div>
      )}
    </fieldset>
  );
}

function ScaleFields({
  item,
  onChange,
}: {
  item: LikertItem;
  onChange: (item: QuestionnaireItem) => void;
}): ReactNode {
  return (
    <>
      <div className="row">
        <NumberField
          label="From"
          min={-100}
          max={1_000}
          value={item.min}
          onChange={(min) => {
            onChange({ ...item, min });
          }}
        />
        <NumberField
          label="To"
          min={-100}
          max={1_000}
          value={item.max}
          onChange={(max) => {
            onChange({ ...item, max });
          }}
        />
        <NumberField
          label="In steps of"
          min={1}
          max={100}
          value={item.step}
          onChange={(step) => {
            onChange({ ...item, step });
          }}
        />
        <label className="grow">
          Label at the low end
          <input
            maxLength={60}
            value={item.minLabel}
            onChange={(e) => {
              onChange({ ...item, minLabel: e.target.value });
            }}
          />
        </label>
        <label className="grow">
          Label at the high end
          <input
            maxLength={60}
            value={item.maxLabel}
            onChange={(e) => {
              onChange({ ...item, maxLabel: e.target.value });
            }}
          />
        </label>
      </div>
      <div className="row">
        <label>
          Subscale (optional)
          <input
            placeholder="such as workload"
            maxLength={64}
            value={item.subscale ?? ''}
            onChange={(e) => {
              const value = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-');
              onChange({ ...item, subscale: value === '' ? null : value });
            }}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={item.reverse}
            disabled={item.subscale === null}
            onChange={(e) => {
              onChange({ ...item, reverse: e.target.checked });
            }}
          />
          <span>Reverse-scored in its subscale</span>
        </label>
      </div>
    </>
  );
}

function ChoiceFields({
  item,
  onChange,
}: {
  item: ChoiceItem;
  onChange: (item: QuestionnaireItem) => void;
}): ReactNode {
  const setOption = (index: number, label: string): void => {
    onChange({
      ...item,
      options: item.options.map((o, i) => (i === index ? { ...o, label } : o)),
    });
  };
  return (
    <div className="subsection">
      <label className="check">
        <input
          type="checkbox"
          checked={item.multiple}
          onChange={(e) => {
            onChange({ ...item, multiple: e.target.checked });
          }}
        />
        <span>Allow more than one answer</span>
      </label>
      <ol className="option-editors">
        {item.options.map((option, index) => (
          <li key={option.id} className="row">
            <label className="grow">
              <span className="visually-hidden">Option {index + 1}</span>
              <input
                maxLength={200}
                value={option.label}
                onChange={(e) => {
                  setOption(index, e.target.value);
                }}
              />
            </label>
            <code className="muted small" title="Stored as">
              {option.id}
            </code>
            <button
              type="button"
              className="ghost icon-only small danger-text"
              aria-label={`Remove option ${String(index + 1)}`}
              disabled={item.options.length <= 2}
              onClick={() => {
                onChange({ ...item, options: item.options.filter((_, i) => i !== index) });
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </li>
        ))}
      </ol>
      <div className="actions">
        <button
          type="button"
          className="small"
          disabled={item.options.length >= 20}
          onClick={() => {
            const id = freeId(
              item.options.map((o) => o.id),
              'option',
            );
            onChange({
              ...item,
              options: [...item.options, { id, label: `Option ${id.slice(7)}` }],
            });
          }}
        >
          <Icon name="plus" size={16} /> Option
        </button>
      </div>
    </div>
  );
}
