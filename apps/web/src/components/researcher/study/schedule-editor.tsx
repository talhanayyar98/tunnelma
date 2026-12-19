'use client';

import type {
  ScheduledSession,
  ScheduledSessionInput,
  StudyLanguage,
  TaskListItem,
  TaskSetListItem,
} from '@tunnelma/shared';
import { sessionTitle } from '@tunnelma/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { fromLocalInput, toLocalInput } from '../../../lib/dates';
import { Alert } from '../../ui/alert';
import { Icon } from '../../ui/icons';

export const MAX_SESSIONS = 20;

/** The schedule as researchers edit it: the server fixes the task versions. */
export function scheduleInput(schedule: ScheduledSession[]): ScheduledSessionInput[] {
  return schedule.map(({ tasks: _tasks, ...rest }) => rest);
}

/** Tasks of the schedule that were never tested in the version a session would get. */
export function untestedTasks(
  schedule: ScheduledSessionInput[],
  sets: TaskSetListItem[],
  tasks: TaskListItem[],
): TaskListItem[] {
  const ids = new Set(
    schedule.flatMap((s) => sets.find((set) => set.id === s.taskSetId)?.taskIds ?? []),
  );
  return tasks.filter((t) => ids.has(t.id) && t.testedVersion !== t.version);
}

/**
 * The sessions of a study, in order. Before the study opens everything can change. Once it is
 * open, the sessions it had are fixed (their task sets and versions, their order); new ones can
 * be added at the end, and titles and opening rules can still change.
 */
export function ScheduleEditor({
  value,
  saved,
  opened,
  language,
  taskSets,
  tasks,
  onChange,
  onNewerVersions,
}: {
  value: ScheduledSessionInput[];
  /** The schedule as saved, with the fixed task versions. */
  saved: ScheduledSession[];
  opened: boolean;
  /** Participants see session titles: new ones are named in their language. */
  language: StudyLanguage;
  taskSets: TaskSetListItem[];
  tasks: TaskListItem[];
  onChange: (next: ScheduledSessionInput[]) => void;
  onNewerVersions: () => void;
}): ReactNode {
  const fixed = opened ? saved.length : 0;
  const titleOf = (id: string): string => tasks.find((t) => t.id === id)?.title ?? id;
  const update = (index: number, change: Partial<ScheduledSessionInput>): void => {
    onChange(value.map((s, i) => (i === index ? { ...s, ...change } : s)));
  };
  const move = (index: number, by: number): void => {
    const next = [...value];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    onChange(next);
  };
  const newerAvailable = saved.some((s) =>
    s.tasks.some((t) => {
      const latest = tasks.find((task) => task.id === t.id);
      return latest !== undefined && latest.version !== t.version;
    }),
  );

  return (
    <div className="schedule">
      {opened && (
        <Alert tone="info">
          The study is open, so its sessions keep their task sets and task versions. You can still
          add sessions at the end and change titles and opening times.
          {newerAvailable && (
            <>
              {' '}
              Some tasks have newer versions.{' '}
              <button type="button" className="link-button" onClick={onNewerVersions}>
                Use the newer versions
              </button>
            </>
          )}
        </Alert>
      )}
      <ol className="schedule-list">
        {value.map((session, i) => {
          const locked = i < fixed;
          const set = taskSets.find((s) => s.id === session.taskSetId);
          const fixedTasks = saved[i]?.tasks ?? [];
          const shown = locked
            ? fixedTasks.map((t) => ({ id: t.id, version: t.version }))
            : (set?.taskIds ?? []).map((id) => ({ id, version: null }));
          const choices = taskSets.filter((s) => !s.archivedAt || s.id === session.taskSetId);
          const n = String(i + 1);
          return (
            // Sessions have no id of their own; the position is what the study keeps.
            <li key={i} className="schedule-item">
              <div className="schedule-head">
                <span className="task-index" aria-hidden="true">
                  {n}
                </span>
                <label className="schedule-title">
                  <span className="visually-hidden">Title of session {n}</span>
                  <input
                    required
                    maxLength={100}
                    value={session.title}
                    onChange={(e) => {
                      update(i, { title: e.target.value });
                    }}
                  />
                </label>
                <span className="task-actions">
                  <button
                    type="button"
                    className="ghost icon-only"
                    aria-label={`Move session ${n} up`}
                    disabled={i <= fixed}
                    onClick={() => {
                      move(i, -1);
                    }}
                  >
                    <Icon name="arrow-up" size={16} />
                  </button>
                  <button
                    type="button"
                    className="ghost icon-only"
                    aria-label={`Move session ${n} down`}
                    disabled={locked || i === value.length - 1}
                    onClick={() => {
                      move(i, 1);
                    }}
                  >
                    <Icon name="arrow-down" size={16} />
                  </button>
                  <button
                    type="button"
                    className="ghost icon-only remove"
                    aria-label={`Remove session ${n}`}
                    disabled={locked || value.length === 1}
                    onClick={() => {
                      onChange(value.filter((_, j) => j !== i));
                    }}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </span>
              </div>
              <div className="row">
                <label>
                  Task set
                  <select
                    value={session.taskSetId ?? ''}
                    disabled={locked}
                    aria-invalid={!session.taskSetId}
                    onChange={(e) => {
                      update(i, { taskSetId: e.target.value === '' ? null : e.target.value });
                    }}
                  >
                    <option value="">Choose a task set</option>
                    {choices.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.taskIds.length} tasks)
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Opens at (optional)
                  <input
                    type="datetime-local"
                    value={toLocalInput(session.opensAt)}
                    onChange={(e) => {
                      update(i, { opensAt: fromLocalInput(e.target.value) });
                    }}
                  />
                </label>
                {i > 0 && (
                  <label>
                    Hours after the previous session (optional)
                    <input
                      type="number"
                      min={1}
                      max={8760}
                      placeholder="none"
                      value={session.minGapHours ?? ''}
                      onChange={(e) => {
                        update(i, {
                          minGapHours: e.target.value === '' ? null : Number(e.target.value),
                        });
                      }}
                    />
                  </label>
                )}
              </div>
              {shown.length > 0 && (
                <p className="schedule-tasks">
                  {locked ? 'Fixed versions: ' : 'Tasks: '}
                  {shown.map((t, j) => (
                    <span key={t.id}>
                      {j > 0 && ', '}
                      {titleOf(t.id)}
                      {t.version !== null && <code className="code-chip">{t.version}</code>}
                    </span>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <div className="actions">
        <button
          type="button"
          className="small"
          disabled={value.length >= MAX_SESSIONS}
          onClick={() => {
            onChange([
              ...value,
              {
                title: sessionTitle(value.length + 1, language),
                taskSetId: value.at(-1)?.taskSetId ?? null,
                opensAt: null,
                minGapHours: null,
              },
            ]);
          }}
        >
          <Icon name="plus" size={16} /> Add session
        </button>
        <Link className="button small ghost" href="/researcher/task-sets/new">
          <Icon name="layers" size={16} /> New task set
        </Link>
      </div>
      <p className="field-hint">
        A participant’s next session opens after they finish the previous one, once its opening time
        and waiting hours have passed. Test participants can start the next session at once.
      </p>
    </div>
  );
}
