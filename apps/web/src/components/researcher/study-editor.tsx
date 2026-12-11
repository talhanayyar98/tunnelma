'use client';

import type { CheckinConfig, Study, StudyMode, StudyStatus, StudyUpdate } from '@tunnelma/shared';
import { StudyResponse, TaskListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/use-api';
import { useBeforeUnload } from '../../lib/use-before-unload';
import { Alert } from '../ui/alert';
import { CopyButton } from '../ui/copy-button';
import { ConfirmDialog } from '../ui/dialog';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { Loading, Spinner } from '../ui/spinner';
import { useToast } from '../ui/toast';
import { useCanEdit } from './shell';

interface Draft {
  title: string;
  description: string;
  mode: StudyMode;
  status: StudyStatus;
  consentText: string;
  checkins: CheckinConfig;
  taskIds: string[];
  retentionDays: number | null;
}

function draftOf(study: Study): Draft {
  return {
    title: study.title,
    description: study.description,
    mode: study.mode,
    status: study.status,
    consentText: study.consentVersions.at(-1)?.text ?? '',
    checkins: study.checkins,
    taskIds: study.taskIds,
    retentionDays: study.retentionDays,
  };
}

/** Only the fields that changed, so saving the same consent text does not make a new version. */
function changes(before: Draft, after: Draft): StudyUpdate {
  const patch: StudyUpdate = {};
  for (const key of Object.keys(after) as (keyof Draft)[]) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      Object.assign(patch, { [key]: after[key] });
    }
  }
  return patch;
}

function problemText(error: unknown): string {
  if (error instanceof ApiRequestError && Array.isArray(error.details)) {
    const issues = error.details as { path?: unknown[]; message?: string }[];
    return `${error.message} ${issues.map((i) => `${(i.path ?? []).join('.')}: ${i.message ?? ''}`).join('; ')}`;
  }
  return errorMessage(error);
}

/** Things that are hard to take back, and so are asked about first. */
type Question = 'new-code' | 'open' | 'close' | 'discard';

export function StudyEditor({ id }: { id: string }): ReactNode {
  const { data, error } = useApi(`/studies/${id}`, StudyResponse);
  if (error !== undefined) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!data) return <Loading>Loading the study…</Loading>;
  return <Editor key={data.study.updatedAt} initial={data.study} />;
}

function Editor({ initial }: { initial: Study }): ReactNode {
  const canEdit = useCanEdit();
  const toast = useToast();
  const tasks = useApi('/tasks', TaskListResponse);
  const [study, setStudy] = useState(initial);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const patch = changes(draftOf(study), draft);
  const dirty = Object.keys(patch).length > 0;
  useBeforeUnload(dirty);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setDraft((d) => ({ ...d, [key]: value }));
    setProblem(null);
  };
  const setCheckins = (value: Partial<CheckinConfig>): void => {
    set('checkins', { ...draft.checkins, ...value });
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      const { study: saved } = await api(`/studies/${study.id}`, {
        method: 'PATCH',
        body: patch,
        schema: StudyResponse,
      });
      setStudy(saved);
      setDraft(draftOf(saved));
      toast('Study saved');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
      setQuestion(null);
    }
  };

  /** Opening or closing the study is asked about first; other changes save at once. */
  const submit = (): void => {
    if (!dirty || saving) return;
    if (patch.status === 'closed') setQuestion('close');
    else if (patch.status === 'active' && study.status === 'draft') setQuestion('open');
    else void save();
  };

  const newCode = async (): Promise<void> => {
    try {
      const { study: saved } = await api(`/studies/${study.id}/join-code`, {
        method: 'POST',
        schema: StudyResponse,
      });
      setStudy(saved);
      toast(`New join code: ${saved.joinCode}`);
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setQuestion(null);
    }
  };

  const consentVersion = study.consentVersions.at(-1)?.version ?? 1;
  const joinUrl =
    typeof window === 'undefined' ? '' : `${window.location.origin}/join/${study.joinCode}`;
  const selected = draft.taskIds;
  const available = tasks.data?.tasks ?? [];
  const titleOf = (taskId: string): string =>
    available.find((t) => t.id === taskId)?.title ?? taskId;
  const move = (index: number, by: number): void => {
    const next = [...selected];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    set('taskIds', next);
  };
  const locked = !canEdit || saving;

  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/researcher">Studies</Link>
          </li>
          <li aria-current="page">{study.title}</li>
        </ol>
      </nav>
      <div className="title-row">
        <h1>{study.title}</h1>
        <span className="pill" data-status={study.status}>
          {study.status}
        </span>
        {study.synthetic && <span className="tag">demo</span>}
        <div className="actions">
          <Link className="button" href={`/researcher/studies/${study.id}/sessions`}>
            <Icon name="users" /> Sessions
          </Link>
          {canEdit && (
            <a className="button" href={`/api/studies/${study.id}/export`} download>
              <Icon name="download" /> Download export (zip)
            </a>
          )}
        </div>
      </div>

      <div className="editor-layout">
        <section className="card join-panel" aria-labelledby="joining-title">
          <div className="join-code-box">
            <span>Join code</span>
            <code className="join-code">{study.joinCode}</code>
          </div>
          <div>
            <h2 id="joining-title">Joining</h2>
            <p className="muted">
              Participants go to <code>{joinUrl}</code> or enter the code at /join.{' '}
              {study.status === 'active'
                ? 'The study is open, so they can join now.'
                : 'They can join only while the study is active.'}
            </p>
            <div className="actions">
              <CopyButton text={study.joinCode} label="Copy code" />
              <CopyButton text={joinUrl} label="Copy link" />
              {canEdit && (
                <button
                  type="button"
                  className="small ghost"
                  onClick={() => {
                    setQuestion('new-code');
                  }}
                >
                  <Icon name="refresh" size={16} /> New code
                </button>
              )}
            </div>
          </div>
        </section>

        <form
          className="editor-layout"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Section icon="edit" title="Study" hint="What researchers see, and who can join">
            <fieldset disabled={locked} className="section-body">
              <label>
                Title
                <input
                  required
                  maxLength={200}
                  value={draft.title}
                  onChange={(e) => {
                    set('title', e.target.value);
                  }}
                />
              </label>
              <label>
                Description (for researchers)
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={draft.description}
                  onChange={(e) => {
                    set('description', e.target.value);
                  }}
                />
              </label>
              <div className="row">
                <label>
                  Status
                  <select
                    value={draft.status}
                    onChange={(e) => {
                      set('status', e.target.value as StudyStatus);
                    }}
                  >
                    <option value="draft">draft: being prepared</option>
                    <option value="active">active: participants can join</option>
                    <option value="closed">closed: no new sessions</option>
                  </select>
                </label>
                <label>
                  Mode
                  <select
                    value={draft.mode}
                    disabled={study.status !== 'draft'}
                    onChange={(e) => {
                      set('mode', e.target.value as StudyMode);
                    }}
                  >
                    <option value="course">course: no biometric signals</option>
                    <option value="lab">lab: optional webcam and mouse</option>
                  </select>
                </label>
                <label>
                  Keep data for (days after closing)
                  <input
                    type="number"
                    min={1}
                    placeholder="no limit set"
                    value={draft.retentionDays ?? ''}
                    onChange={(e) => {
                      set('retentionDays', e.target.value === '' ? null : Number(e.target.value));
                    }}
                  />
                </label>
              </div>
              {study.status !== 'draft' && (
                <p className="field-hint">
                  The mode can only be changed while the study is a draft.
                </p>
              )}
            </fieldset>
          </Section>

          <Section
            icon="book"
            title="Consent text"
            hint={`Markdown. This is version ${String(consentVersion)}.`}
          >
            <fieldset disabled={locked} className="section-body">
              <textarea
                rows={14}
                aria-label="Consent text (Markdown)"
                value={draft.consentText}
                onChange={(e) => {
                  set('consentText', e.target.value);
                }}
              />
              <p className="field-hint">
                Saving a changed text makes version {consentVersion + 1}; each participant’s consent
                records the version they saw.
              </p>
            </fieldset>
          </Section>

          <Section
            icon="list"
            title="Tasks"
            hint={`${String(selected.length)} in this study, shown in this order`}
          >
            <fieldset disabled={locked} className="section-body">
              {selected.length === 0 && (
                <Alert tone="warning">No tasks yet: add some from the library below.</Alert>
              )}
              {selected.length > 0 && (
                <ol className="task-order">
                  {selected.map((taskId, i) => (
                    <li key={taskId}>
                      <span className="task-index" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="task-name">
                        {titleOf(taskId)} <code className="code-chip">{taskId}</code>
                      </span>
                      <span className="task-actions">
                        <button
                          type="button"
                          className="ghost icon-only"
                          aria-label="Move up"
                          disabled={i === 0}
                          onClick={() => {
                            move(i, -1);
                          }}
                        >
                          <Icon name="arrow-up" size={16} />
                        </button>
                        <button
                          type="button"
                          className="ghost icon-only"
                          aria-label="Move down"
                          disabled={i === selected.length - 1}
                          onClick={() => {
                            move(i, 1);
                          }}
                        >
                          <Icon name="arrow-down" size={16} />
                        </button>
                        <button
                          type="button"
                          className="ghost icon-only remove"
                          aria-label={`Remove ${titleOf(taskId)}`}
                          onClick={() => {
                            set(
                              'taskIds',
                              selected.filter((t) => t !== taskId),
                            );
                          }}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {available.some((t) => !selected.includes(t.id)) && (
                <div className="subsection">
                  <p className="subsection-title">Task library</p>
                  <div className="task-library">
                    {available
                      .filter((t) => !selected.includes(t.id))
                      .map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className="add-chip"
                          onClick={() => {
                            set('taskIds', [...selected, t.id]);
                          }}
                        >
                          <Icon name="plus" size={14} /> {t.title}{' '}
                          <span className="chip" data-difficulty={t.difficulty}>
                            {t.difficulty}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </fieldset>
          </Section>

          <Section
            icon="message"
            title="Check-ins"
            hint="Short questions about how participants feel, asked during the tasks"
          >
            <fieldset disabled={locked} className="section-body">
              <label className="switch-row">
                <input
                  type="checkbox"
                  className="switch"
                  checked={draft.checkins.enabled}
                  onChange={(e) => {
                    setCheckins({ enabled: e.target.checked });
                  }}
                />
                <span>Ask participants how they feel during the tasks</span>
              </label>
              <label>
                Question
                <input
                  maxLength={120}
                  value={draft.checkins.prompt}
                  onChange={(e) => {
                    setCheckins({ prompt: e.target.value });
                  }}
                />
              </label>
              <div className="subsection">
                <p className="subsection-title">Answers (id and label)</p>
                <div className="answers">
                  {draft.checkins.items.map((item, i) => (
                    <div key={i} className="answer-row">
                      <input
                        aria-label="Answer id"
                        value={item.id}
                        onChange={(e) => {
                          setCheckins({
                            items: draft.checkins.items.map((x, j) =>
                              j === i ? { ...x, id: e.target.value } : x,
                            ),
                          });
                        }}
                      />
                      <input
                        aria-label="Answer label"
                        value={item.label}
                        onChange={(e) => {
                          setCheckins({
                            items: draft.checkins.items.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          });
                        }}
                      />
                      <button
                        type="button"
                        className="ghost icon-only"
                        aria-label={`Remove the answer ${item.label}`}
                        disabled={draft.checkins.items.length <= 2}
                        onClick={() => {
                          setCheckins({ items: draft.checkins.items.filter((_, j) => j !== i) });
                        }}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="small"
                    disabled={draft.checkins.items.length >= 12}
                    onClick={() => {
                      setCheckins({
                        items: [
                          ...draft.checkins.items,
                          {
                            id: `answer-${String(draft.checkins.items.length + 1)}`,
                            label: 'New answer',
                          },
                        ],
                      });
                    }}
                  >
                    <Icon name="plus" size={16} /> Add an answer
                  </button>
                </div>
              </div>
              <label className="switch-row">
                <input
                  type="checkbox"
                  className="switch"
                  checked={draft.checkins.sliders}
                  onChange={(e) => {
                    setCheckins({ sliders: e.target.checked });
                  }}
                />
                <span>Also show valence and arousal sliders (1–9)</span>
              </label>
              <div className="subsection">
                <p className="subsection-title">When</p>
                <div className="row">
                  <NumberField
                    label="Every (s of task time)"
                    value={draft.checkins.intervalSec}
                    onChange={(v) => {
                      setCheckins({ intervalSec: v });
                    }}
                  />
                  <NumberField
                    label="± spread (s)"
                    value={draft.checkins.jitterSec}
                    onChange={(v) => {
                      setCheckins({ jitterSec: v });
                    }}
                  />
                  <NumberField
                    label="Minimum gap (s)"
                    value={draft.checkins.minGapSec}
                    onChange={(v) => {
                      setCheckins({ minGapSec: v });
                    }}
                  />
                  <NumberField
                    label="Closes after (s)"
                    value={draft.checkins.expireSec}
                    onChange={(v) => {
                      setCheckins({ expireSec: v });
                    }}
                  />
                </div>
                <div className="row">
                  <label className="switch-row">
                    <input
                      type="checkbox"
                      className="switch"
                      checked={draft.checkins.failedRuns.enabled}
                      onChange={(e) => {
                        setCheckins({
                          failedRuns: { ...draft.checkins.failedRuns, enabled: e.target.checked },
                        });
                      }}
                    />
                    <span>After failed runs</span>
                  </label>
                  <NumberField
                    label="Failed runs"
                    value={draft.checkins.failedRuns.count}
                    onChange={(v) => {
                      setCheckins({ failedRuns: { ...draft.checkins.failedRuns, count: v } });
                    }}
                  />
                  <NumberField
                    label="within (s)"
                    value={draft.checkins.failedRuns.windowSec}
                    onChange={(v) => {
                      setCheckins({ failedRuns: { ...draft.checkins.failedRuns, windowSec: v } });
                    }}
                  />
                </div>
                <div className="row">
                  <label className="switch-row">
                    <input
                      type="checkbox"
                      className="switch"
                      checked={draft.checkins.idleAfterError.enabled}
                      onChange={(e) => {
                        setCheckins({
                          idleAfterError: {
                            ...draft.checkins.idleAfterError,
                            enabled: e.target.checked,
                          },
                        });
                      }}
                    />
                    <span>After a failed run and no editing</span>
                  </label>
                  <NumberField
                    label="for (s)"
                    value={draft.checkins.idleAfterError.idleSec}
                    onChange={(v) => {
                      setCheckins({
                        idleAfterError: { ...draft.checkins.idleAfterError, idleSec: v },
                      });
                    }}
                  />
                </div>
              </div>
            </fieldset>
          </Section>

          {problem && <Alert tone="error">{problem}</Alert>}

          {canEdit && (
            <div className="save-bar" data-dirty={dirty}>
              <span className="save-state" role="status">
                {dirty ? (
                  <>
                    <i className="dot" aria-hidden="true" /> Unsaved changes
                  </>
                ) : (
                  <>
                    <Icon name="check" size={16} /> All changes saved
                  </>
                )}
              </span>
              {dirty && (
                <button
                  type="button"
                  className="ghost"
                  disabled={saving}
                  onClick={() => {
                    setQuestion('discard');
                  }}
                >
                  <Icon name="undo" size={16} /> Undo changes
                </button>
              )}
              <button type="submit" className="primary" disabled={!dirty || saving}>
                {saving && <Spinner />}
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          )}
        </form>
      </div>

      <ConfirmDialog
        open={question === 'new-code'}
        title="Make a new join code?"
        icon="refresh"
        confirmLabel="Make a new code"
        onConfirm={() => void newCode()}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          The code <strong>{study.joinCode}</strong> stops working at once. Anyone who has not
          joined yet needs the new code; people who have joined already are not affected.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'open'}
        title="Open the study?"
        icon="activity"
        tone="ok"
        confirmLabel="Open and save"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={() => void save()}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          Participants can join with the code <strong>{study.joinCode}</strong> as soon as you save.
          The mode (<strong>{draft.mode}</strong>) can’t be changed after that.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'close'}
        title="Close the study?"
        icon="lock"
        tone="bad"
        kind="danger"
        confirmLabel="Close and save"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={() => void save()}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          No one can join or start a new session after this. The data collected so far stays and can
          still be exported.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'discard'}
        title="Undo your changes?"
        icon="undo"
        kind="danger"
        confirmLabel="Undo changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setDraft(draftOf(study));
          setProblem(null);
          setQuestion(null);
        }}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>Everything you changed since the last save goes back to how it was.</p>
      </ConfirmDialog>
    </>
  );
}

/** A card with a heading, for one part of the form. */
function Section({
  icon,
  title,
  hint,
  children,
}: {
  icon: IconName;
  title: string;
  hint: string;
  children: ReactNode;
}): ReactNode {
  const id = `section-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section className="card section" aria-labelledby={id}>
      <header className="card-head">
        <span className="icon-badge">
          <Icon name={icon} size={20} />
        </span>
        <div>
          <h2 id={id}>{title}</h2>
          <p>{hint}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}): ReactNode {
  return (
    <label>
      {props.label}
      <input
        type="number"
        min={0}
        value={props.value}
        onChange={(e) => {
          props.onChange(Number(e.target.value));
        }}
      />
    </label>
  );
}
