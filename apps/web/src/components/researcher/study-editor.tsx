'use client';

import type { CheckinConfig, Study, StudyMode, StudyStatus, StudyUpdate } from '@tunnelma/shared';
import { StudyResponse, TaskListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/use-api';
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

export function StudyEditor({ id }: { id: string }): ReactNode {
  const { data, error } = useApi(`/studies/${id}`, StudyResponse);
  if (error !== undefined) return <p role="alert">{errorMessage(error)}</p>;
  if (!data) return <p role="status">Loading…</p>;
  return <Editor key={data.study.updatedAt} initial={data.study} />;
}

function Editor({ initial }: { initial: Study }): ReactNode {
  const canEdit = useCanEdit();
  const tasks = useApi('/tasks', TaskListResponse);
  const [study, setStudy] = useState(initial);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const patch = changes(draftOf(study), draft);
  const dirty = Object.keys(patch).length > 0;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setDraft((d) => ({ ...d, [key]: value }));
    setMessage(null);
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
      setMessage({ ok: true, text: 'Saved.' });
    } catch (e) {
      setMessage({ ok: false, text: problemText(e) });
    } finally {
      setSaving(false);
    }
  };

  const newCode = async (): Promise<void> => {
    try {
      const { study: saved } = await api(`/studies/${study.id}/join-code`, {
        method: 'POST',
        schema: StudyResponse,
      });
      setStudy(saved);
    } catch (e) {
      setMessage({ ok: false, text: problemText(e) });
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

  return (
    <>
      <div className="title-row">
        <h1>{study.title}</h1>
        <span className="tag" data-status={study.status}>
          {study.status}
        </span>
        {study.synthetic && <span className="tag">demo</span>}
      </div>
      <p className="actions">
        <Link className="button" href={`/researcher/studies/${study.id}/sessions`}>
          Sessions
        </Link>
        {canEdit && (
          <a className="button" href={`/api/studies/${study.id}/export`} download>
            Download export (zip)
          </a>
        )}
      </p>

      <section className="panel">
        <h2>Joining</h2>
        <p>
          Join code <code className="join-code">{study.joinCode}</code>{' '}
          {canEdit && (
            <button type="button" onClick={() => void newCode()}>
              New code
            </button>
          )}
        </p>
        <p className="muted">
          Participants go to <code>{joinUrl}</code> or enter the code at /join.{' '}
          {study.status === 'active'
            ? 'The study is open, so they can join now.'
            : 'They can join only while the study is active.'}
        </p>
      </section>

      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty && !saving) void save();
        }}
      >
        <fieldset disabled={!canEdit || saving}>
          <legend>Study</legend>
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
            <p className="muted">The mode can only be changed while the study is a draft.</p>
          )}
        </fieldset>

        <fieldset disabled={!canEdit || saving}>
          <legend>Consent text (Markdown)</legend>
          <textarea
            rows={14}
            value={draft.consentText}
            onChange={(e) => {
              set('consentText', e.target.value);
            }}
          />
          <p className="muted">
            This is version {consentVersion}. Saving a changed text makes version{' '}
            {consentVersion + 1}; each participant’s consent records the version they saw.
          </p>
        </fieldset>

        <fieldset disabled={!canEdit || saving}>
          <legend>Tasks</legend>
          {selected.length === 0 && <p className="muted">No tasks yet: add some below.</p>}
          <ol className="task-order">
            {selected.map((taskId, i) => (
              <li key={taskId}>
                <span>{titleOf(taskId)}</span> <code>{taskId}</code>
                <button
                  type="button"
                  aria-label="Move up"
                  disabled={i === 0}
                  onClick={() => {
                    move(i, -1);
                  }}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label="Move down"
                  disabled={i === selected.length - 1}
                  onClick={() => {
                    move(i, 1);
                  }}
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => {
                    set(
                      'taskIds',
                      selected.filter((t) => t !== taskId),
                    );
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ol>
          <div className="task-library">
            {available
              .filter((t) => !selected.includes(t.id))
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    set('taskIds', [...selected, t.id]);
                  }}
                >
                  + {t.title} <span className="muted">({t.difficulty})</span>
                </button>
              ))}
          </div>
        </fieldset>

        <fieldset disabled={!canEdit || saving}>
          <legend>Check-ins</legend>
          <label className="check">
            <input
              type="checkbox"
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
          <div className="items">
            <span>Answers (id and label)</span>
            {draft.checkins.items.map((item, i) => (
              <div key={i} className="row">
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
                  disabled={draft.checkins.items.length <= 2}
                  onClick={() => {
                    setCheckins({ items: draft.checkins.items.filter((_, j) => j !== i) });
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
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
              Add an answer
            </button>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.checkins.sliders}
              onChange={(e) => {
                setCheckins({ sliders: e.target.checked });
              }}
            />
            <span>Also show valence and arousal sliders (1–9)</span>
          </label>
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
            <label className="check">
              <input
                type="checkbox"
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
            <label className="check">
              <input
                type="checkbox"
                checked={draft.checkins.idleAfterError.enabled}
                onChange={(e) => {
                  setCheckins({
                    idleAfterError: { ...draft.checkins.idleAfterError, enabled: e.target.checked },
                  });
                }}
              />
              <span>After a failed run and no editing</span>
            </label>
            <NumberField
              label="for (s)"
              value={draft.checkins.idleAfterError.idleSec}
              onChange={(v) => {
                setCheckins({ idleAfterError: { ...draft.checkins.idleAfterError, idleSec: v } });
              }}
            />
          </div>
        </fieldset>

        {canEdit && (
          <div className="save-bar">
            <button type="submit" className="primary" disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {dirty && (
              <button
                type="button"
                onClick={() => {
                  setDraft(draftOf(study));
                  setMessage(null);
                }}
              >
                Undo changes
              </button>
            )}
            {message && (
              <span
                role={message.ok ? 'status' : 'alert'}
                className={message.ok ? 'ok' : undefined}
              >
                {message.text}
              </span>
            )}
          </div>
        )}
      </form>
    </>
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
