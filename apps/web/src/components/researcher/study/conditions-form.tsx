'use client';

import type {
  Assignment,
  AssignmentMethod,
  CheckinItem,
  CollaborationConfig,
  Condition,
  GroupFormation,
  Grouping,
  SupportConfig,
  SupportType,
} from '@tunnelma/shared';
import {
  ConditionListResponse,
  ConditionResponse,
  DEFAULT_SUPPORT,
  StudyResponse,
} from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../../lib/api';
import { groupLabel } from '../../../lib/study/groups';
import { defaultRule, ruleOf, templatesOf, withRule } from '../../../lib/study/support';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { ConfirmDialog } from '../../ui/dialog';
import { Icon } from '../../ui/icons';
import { Loading, Spinner } from '../../ui/spinner';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { NumberField, SaveBar, Section, Switch } from './form-parts';
import { GroupWorkFields } from './group-work-fields';
import { useStudy } from './study-frame';

export const MAX_CONDITIONS = 8;

const METHODS: { value: AssignmentMethod; label: string; text: string }[] = [
  {
    value: 'block',
    label: 'Balanced blocks',
    text: 'Each block of participants has every condition equally often, in random order.',
  },
  {
    value: 'random',
    label: 'At random',
    text: 'Each participant gets a condition at random; group sizes can differ.',
  },
  {
    value: 'manual',
    label: 'Chosen in advance',
    text: 'You choose the condition when you make personal codes on the Participants page. The join code does not work.',
  },
];

const FORMATIONS: { value: GroupFormation; label: string; text: string }[] = [
  {
    value: 'random',
    label: 'From the waiting room',
    text: 'Participants of the same condition and session are grouped as they arrive, anew in every session.',
  },
  {
    value: 'manual',
    label: 'Teams you make',
    text: 'You make personal codes in teams on the Participants page; each team works together in every session. Needs conditions chosen in advance.',
  },
];

const SUPPORT_TYPES: { value: SupportType; label: string; disabled?: boolean }[] = [
  { value: 'none', label: 'No support: triggers are only logged' },
  { value: 'scripted', label: 'Scripted hints: the task’s hints, then the general hints below' },
  {
    value: 'llm',
    label: 'Generated hints: written by a language model, scripted ones when it fails',
  },
];

/** The study's conditions, and how participants are assigned to them. */
export function StudyConditions(): ReactNode {
  const { study } = useStudy();
  const canEdit = useCanEdit();
  const toast = useToast();
  const { data, error, reload } = useApi(`/studies/${study.id}/conditions`, ConditionListResponse);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const opened = study.openedAt !== null;

  if (error !== undefined) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!data) return <Loading>Loading the conditions…</Loading>;
  const { conditions } = data;

  const add = async (): Promise<void> => {
    setAdding(true);
    setProblem(null);
    try {
      const names = new Set(conditions.map((c) => c.name.toLowerCase()));
      let n = conditions.length + 1;
      while (names.has(`condition ${String(n)}`)) n += 1;
      await api(`/studies/${study.id}/conditions`, {
        method: 'POST',
        body: { name: `Condition ${String(n)}`, support: { ...DEFAULT_SUPPORT, type: 'scripted' } },
        schema: ConditionResponse,
      });
      reload();
      toast('Condition added');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="editor-layout">
      <AssignmentForm conditions={conditions.length} />
      {conditions.some((c) => c.groupSize > 1) && <GroupingForm />}
      {opened && (
        <Alert tone="info">
          The study is open, so its conditions and their support settings stay as they are. You can
          still rename them.
        </Alert>
      )}
      {conditions.map((condition) => (
        <ConditionForm
          key={condition.id}
          condition={condition}
          checkinItems={study.checkins.items}
          opened={opened}
          canDelete={!opened && conditions.length > 1}
          onChange={reload}
        />
      ))}
      {problem && <Alert tone="error">{problem}</Alert>}
      {canEdit && !opened && (
        <div className="actions">
          <button
            type="button"
            disabled={adding || conditions.length >= MAX_CONDITIONS}
            onClick={() => void add()}
          >
            {adding ? <Spinner /> : <Icon name="plus" size={16} />} Add condition
          </button>
          {conditions.length >= MAX_CONDITIONS && (
            <span className="muted">A study can have up to {MAX_CONDITIONS} conditions.</span>
          )}
        </div>
      )}
    </div>
  );
}

function AssignmentForm({ conditions }: { conditions: number }): ReactNode {
  const { study, setStudy } = useStudy();
  const canEdit = useCanEdit();
  const toast = useToast();
  const [draft, setDraft] = useState<Assignment>(study.assignment);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(study.assignment);
  const locked = study.openedAt !== null;
  const size = draft.blockSize ?? 2 * conditions;

  const save = async (): Promise<void> => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const { study: saved } = await api(`/studies/${study.id}`, {
        method: 'PATCH',
        body: { assignment: draft },
        schema: StudyResponse,
      });
      setStudy(saved);
      setDraft(saved.assignment);
      toast('Assignment saved');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Section
        icon="users"
        title="Assignment"
        hint={
          locked
            ? 'How participants got their condition; fixed once the study opened'
            : 'How participants get their condition when they first join'
        }
      >
        <fieldset disabled={!canEdit || saving || locked} className="section-body">
          <legend className="visually-hidden">Assignment method</legend>
          {METHODS.map((m) => (
            <label key={m.value} className="check">
              <input
                type="radio"
                name="assignment"
                checked={draft.method === m.value}
                onChange={() => {
                  setDraft({ ...draft, method: m.value });
                  setProblem(null);
                }}
              />
              <span>
                <strong>{m.label}</strong> <span className="muted">{m.text}</span>
              </span>
            </label>
          ))}
          {draft.method === 'block' && (
            <div className="row">
              <label>
                Block size
                <input
                  type="number"
                  min={1}
                  max={200}
                  placeholder={`${String(2 * conditions)} (twice the conditions)`}
                  value={draft.blockSize ?? ''}
                  onChange={(e) => {
                    setDraft({
                      ...draft,
                      blockSize: e.target.value === '' ? null : Number(e.target.value),
                    });
                    setProblem(null);
                  }}
                />
              </label>
            </div>
          )}
          {draft.method === 'block' && conditions > 0 && size % conditions !== 0 && (
            <Alert tone="warning">
              A block of {size} can’t hold the {conditions} conditions equally: choose a multiple of{' '}
              {conditions}.
            </Alert>
          )}
          <p className="field-hint">
            Test participants are assigned the same way, from their own blocks, so trying the study
            never changes the real groups.
          </p>
        </fieldset>
        {problem && <Alert tone="error">{problem}</Alert>}
        {canEdit && !locked && (
          <SaveBar
            dirty={dirty}
            saving={saving}
            onUndo={() => {
              setDraft(study.assignment);
              setProblem(null);
            }}
          />
        )}
      </Section>
    </form>
  );
}

/** How groups form, for conditions with groups. */
function GroupingForm(): ReactNode {
  const { study, setStudy } = useStudy();
  const canEdit = useCanEdit();
  const toast = useToast();
  const [draft, setDraft] = useState<Grouping>(study.grouping);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(study.grouping);
  const locked = study.openedAt !== null;

  const save = async (): Promise<void> => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const { study: saved } = await api(`/studies/${study.id}`, {
        method: 'PATCH',
        body: { grouping: draft },
        schema: StudyResponse,
      });
      setStudy(saved);
      setDraft(saved.grouping);
      toast('Group settings saved');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Section
        icon="users"
        title="Groups"
        hint={
          locked
            ? 'How groups formed; fixed once the study opened'
            : 'How the members of a group find each other, in conditions with groups'
        }
      >
        <fieldset disabled={!canEdit || saving || locked} className="section-body">
          <legend className="visually-hidden">How groups form</legend>
          {FORMATIONS.map((f) => (
            <label key={f.value} className="check">
              <input
                type="radio"
                name="grouping"
                checked={draft.method === f.value}
                onChange={() => {
                  setDraft({ ...draft, method: f.value });
                  setProblem(null);
                }}
              />
              <span>
                <strong>{f.label}</strong> <span className="muted">{f.text}</span>
              </span>
            </label>
          ))}
          {draft.method === 'manual' && study.assignment.method !== 'manual' && (
            <Alert tone="warning">
              Teams need conditions chosen in advance: set the assignment above to “Chosen in
              advance” before the study opens.
            </Alert>
          )}
          <div className="row">
            <Switch
              label="Let a participant start on their own after waiting"
              on={draft.waitMinutes !== null}
              onToggle={(on) => {
                setDraft({ ...draft, waitMinutes: on ? 5 : null });
                setProblem(null);
              }}
            />
            {draft.waitMinutes !== null && (
              <NumberField
                label="for (min)"
                min={1}
                max={120}
                value={draft.waitMinutes}
                onChange={(waitMinutes) => {
                  setDraft({ ...draft, waitMinutes });
                  setProblem(null);
                }}
              />
            )}
          </div>
          <p className="field-hint">
            A session started on its own has no group and is marked “alone” in the data.
          </p>
        </fieldset>
        {problem && <Alert tone="error">{problem}</Alert>}
        {canEdit && !locked && (
          <SaveBar
            dirty={dirty}
            saving={saving}
            onUndo={() => {
              setDraft(study.grouping);
              setProblem(null);
            }}
          />
        )}
      </Section>
    </form>
  );
}

function ConditionForm({
  condition,
  checkinItems,
  opened,
  canDelete,
  onChange,
}: {
  condition: Condition;
  checkinItems: CheckinItem[];
  opened: boolean;
  canDelete: boolean;
  onChange: () => void;
}): ReactNode {
  const canEdit = useCanEdit();
  const toast = useToast();
  const estimationModel = useStudy().study.estimation?.model ?? null;
  const [saved, setSaved] = useState(condition);
  const [name, setName] = useState(condition.name);
  const [support, setSupport] = useState<SupportConfig>(condition.support);
  const [hints, setHints] = useState(condition.support.templates.join('\n'));
  const [groupSize, setGroupSize] = useState(condition.groupSize);
  const [collaboration, setCollaboration] = useState<CollaborationConfig>(condition.collaboration);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const next: SupportConfig = { ...support, templates: templatesOf(hints) };
  const nameChanged = name.trim() !== saved.name;
  const supportChanged = JSON.stringify(next) !== JSON.stringify(saved.support);
  const sizeChanged = groupSize !== saved.groupSize;
  const collaborationChanged =
    JSON.stringify(collaboration) !== JSON.stringify(saved.collaboration);
  const dirty = nameChanged || supportChanged || sizeChanged || collaborationChanged;
  const checkinIds = checkinItems.map((item) => item.id);

  const edit = (change: SupportConfig): void => {
    setSupport(change);
    setProblem(null);
  };
  const failedRuns = ruleOf(support, 'failed_runs');
  const idle = ruleOf(support, 'idle_after_error');
  const answers = ruleOf(support, 'checkin_answer');
  const estimate = ruleOf(support, 'estimated_state');

  const save = async (): Promise<void> => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const { condition: after } = await api(`/conditions/${condition.id}`, {
        method: 'PATCH',
        body: {
          ...(nameChanged && { name: name.trim() }),
          ...(supportChanged && { support: next }),
          ...(sizeChanged && { groupSize }),
          ...(collaborationChanged && { collaboration }),
        },
        schema: ConditionResponse,
      });
      setSaved(after);
      setName(after.name);
      setSupport(after.support);
      setHints(after.support.templates.join('\n'));
      setGroupSize(after.groupSize);
      setCollaboration(after.collaboration);
      toast(`${after.name} saved`);
      // The study's group settings show once a condition has groups.
      if (sizeChanged) onChange();
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (): Promise<void> => {
    try {
      await api(`/conditions/${condition.id}`, { method: 'DELETE' });
      toast(`${saved.name} removed`);
      onChange();
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setConfirmDelete(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Section
        icon="beaker"
        title={saved.name}
        hint={`${groupLabel(saved.groupSize)} · ${SUPPORT_TYPES.find((t) => t.value === saved.support.type)?.label ?? ''}`}
        actions={
          canEdit &&
          canDelete && (
            <button
              type="button"
              className="ghost small danger-text"
              onClick={() => {
                setConfirmDelete(true);
              }}
            >
              <Icon name="trash" size={16} /> Remove
            </button>
          )
        }
      >
        <fieldset disabled={!canEdit || saving} className="section-body">
          <label>
            Name
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setProblem(null);
              }}
            />
          </label>
          <fieldset disabled={opened} className="section-body">
            <label>
              Support
              <select
                value={support.type}
                onChange={(e) => {
                  edit({ ...support, type: e.target.value as SupportType });
                }}
              >
                {SUPPORT_TYPES.map((t) => (
                  <option key={t.value} value={t.value} disabled={t.disabled}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="subsection">
              <p className="subsection-title">
                When support is triggered (logged in every condition)
              </p>
              <div className="row">
                <Switch
                  label="After failed runs"
                  on={failedRuns !== undefined}
                  onToggle={(on) => {
                    edit(
                      withRule(support, 'failed_runs', on ? defaultRule('failed_runs', []) : null),
                    );
                  }}
                />
                {failedRuns && (
                  <>
                    <NumberField
                      label="Failed runs"
                      min={2}
                      max={20}
                      value={failedRuns.count}
                      onChange={(count) => {
                        edit(withRule(support, 'failed_runs', { ...failedRuns, count }));
                      }}
                    />
                    <NumberField
                      label="within (s)"
                      min={10}
                      max={3600}
                      value={failedRuns.windowSec}
                      onChange={(windowSec) => {
                        edit(withRule(support, 'failed_runs', { ...failedRuns, windowSec }));
                      }}
                    />
                  </>
                )}
              </div>
              <div className="row">
                <Switch
                  label="After a failed run and no editing"
                  on={idle !== undefined}
                  onToggle={(on) => {
                    edit(
                      withRule(
                        support,
                        'idle_after_error',
                        on ? defaultRule('idle_after_error', []) : null,
                      ),
                    );
                  }}
                />
                {idle && (
                  <NumberField
                    label="for (s)"
                    min={10}
                    max={3600}
                    value={idle.idleSec}
                    onChange={(idleSec) => {
                      edit(withRule(support, 'idle_after_error', { ...idle, idleSec }));
                    }}
                  />
                )}
              </div>
              <div className="row">
                <Switch
                  label="After a check-in answer"
                  on={answers !== undefined}
                  onToggle={(on) => {
                    edit(
                      withRule(
                        support,
                        'checkin_answer',
                        on ? defaultRule('checkin_answer', checkinIds) : null,
                      ),
                    );
                  }}
                />
                {answers &&
                  checkinItems.map((item) => (
                    <label key={item.id} className="check">
                      <input
                        type="checkbox"
                        checked={answers.itemIds.includes(item.id)}
                        onChange={(e) => {
                          const itemIds = e.target.checked
                            ? [...answers.itemIds, item.id]
                            : answers.itemIds.filter((id) => id !== item.id);
                          edit(withRule(support, 'checkin_answer', { ...answers, itemIds }));
                        }}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
              </div>
              {answers?.itemIds.length === 0 && (
                <Alert tone="warning">Choose at least one answer, or switch this rule off.</Alert>
              )}
              <div className="row">
                <Switch
                  label="After the state estimate says struggling"
                  on={estimate !== undefined}
                  onToggle={(on) => {
                    edit(
                      withRule(
                        support,
                        'estimated_state',
                        on ? defaultRule('estimated_state', []) : null,
                      ),
                    );
                  }}
                />
                {estimate && (
                  <>
                    <label>
                      Probability at least
                      <input
                        type="number"
                        min={0.5}
                        max={0.99}
                        step={0.05}
                        value={estimate.minProbability}
                        onChange={(e) => {
                          edit(
                            withRule(support, 'estimated_state', {
                              ...estimate,
                              minProbability: Number(e.target.value),
                            }),
                          );
                        }}
                      />
                    </label>
                    <NumberField
                      label="in estimates in a row"
                      min={1}
                      max={10}
                      value={estimate.inARow}
                      onChange={(inARow) => {
                        edit(withRule(support, 'estimated_state', { ...estimate, inARow }));
                      }}
                    />
                  </>
                )}
              </div>
              {estimate && (
                <p className="field-hint">
                  The study’s model estimates once a minute whether the participant is struggling.
                  {estimationModel
                    ? ` This study uses ${estimationModel}.`
                    : ' Choose a model under State estimation on the Setup tab first.'}{' '}
                  Estimates are never shown to participants.
                </p>
              )}
              {estimate && groupSize > 1 && (
                <Alert tone="warning">
                  The estimate rule works only in solo conditions: set the group size to 1, or
                  switch this rule off.
                </Alert>
              )}
            </div>

            <div className="subsection">
              <p className="subsection-title">Pacing</p>
              <div className="row">
                <NumberField
                  label="Nothing for the first (s) of a task"
                  max={3600}
                  value={support.graceSec}
                  onChange={(graceSec) => {
                    edit({ ...support, graceSec });
                  }}
                />
                <NumberField
                  label="At least (s) between hints"
                  max={3600}
                  value={support.cooldownSec}
                  onChange={(cooldownSec) => {
                    edit({ ...support, cooldownSec });
                  }}
                />
                <NumberField
                  label="Hints per task, at most"
                  min={1}
                  max={20}
                  value={support.maxPerTask}
                  onChange={(maxPerTask) => {
                    edit({ ...support, maxPerTask });
                  }}
                />
              </div>
            </div>

            <GroupWorkFields
              groupSize={groupSize}
              collaboration={collaboration}
              onGroupSize={(size) => {
                setGroupSize(size);
                setProblem(null);
              }}
              onCollaboration={(config) => {
                setCollaboration(config);
                setProblem(null);
              }}
            />

            {support.type === 'llm' && (
              <p className="field-hint">
                The model and its settings are on the Setup tab. When it can’t give a usable hint in
                time, the task’s next hint is given, then the general hints below.
              </p>
            )}
            {support.type !== 'none' && (
              <label>
                General hints, one per line (used once a task has no hints of its own left)
                <textarea
                  rows={4}
                  value={hints}
                  onChange={(e) => {
                    setHints(e.target.value);
                    setProblem(null);
                  }}
                />
              </label>
            )}
          </fieldset>
        </fieldset>
        {problem && <Alert tone="error">{problem}</Alert>}
        {canEdit && (
          <SaveBar
            dirty={dirty}
            saving={saving}
            onUndo={() => {
              setName(saved.name);
              setSupport(saved.support);
              setHints(saved.support.templates.join('\n'));
              setGroupSize(saved.groupSize);
              setCollaboration(saved.collaboration);
              setProblem(null);
            }}
          />
        )}
      </Section>

      <ConfirmDialog
        open={confirmDelete}
        title={`Remove ${saved.name}?`}
        icon="trash"
        kind="danger"
        confirmLabel="Remove condition"
        onConfirm={() => void remove()}
        onCancel={() => {
          setConfirmDelete(false);
        }}
      >
        <p>The condition and its support settings are removed. This can’t be undone.</p>
      </ConfirmDialog>
    </form>
  );
}
