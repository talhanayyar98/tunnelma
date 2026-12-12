'use client';

import type { TaskDifficulty, TaskListItem } from '@tunnelma/shared';
import { TaskListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import type { ReactNode } from 'react';

import { errorMessage } from '../../../lib/api';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { Icon } from '../../ui/icons';
import { useCanEdit } from '../shell';
import { TableSkeleton } from '../study-list';
import { ImportDialog } from './import-dialog';

type StatusFilter = 'active' | 'archived' | 'all';

const STATUS_LABEL: Record<StatusFilter, string> = {
  active: 'In use',
  archived: 'Archived',
  all: 'All',
};

function matches(task: TaskListItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [task.title, task.id, ...task.tags].some((text) => text.toLowerCase().includes(q));
}

/** Whether the latest version passed "Test this task". */
export function TestedPill({
  task,
}: {
  task: Pick<TaskListItem, 'version' | 'testedVersion'>;
}): ReactNode {
  return task.testedVersion === task.version ? (
    <span className="pill" data-tone="ok">
      tested
    </span>
  ) : (
    <span
      className="pill"
      data-tone="warn"
      title="The latest version has not passed “Test this task”."
    >
      not tested
    </span>
  );
}

export function TaskList(): ReactNode {
  const router = useRouter();
  const canEdit = useCanEdit();
  const [status, setStatus] = useState<StatusFilter>('active');
  const { data, error, reload } = useApi(`/tasks?status=${status}`, TaskListResponse);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [difficulty, setDifficulty] = useState<TaskDifficulty | ''>('');
  const [tag, setTag] = useState('');
  const [importing, setImporting] = useState(false);

  const all = data?.tasks ?? [];
  const tags = [...new Set(all.flatMap((t) => t.tags))].sort();
  const shown = all.filter(
    (t) =>
      matches(t, deferredQuery) &&
      (difficulty === '' || t.difficulty === difficulty) &&
      (tag === '' || t.tags.includes(tag)),
  );
  const filtered = query !== '' || difficulty !== '' || tag !== '';

  return (
    <>
      <div className="title-row">
        <h1>Tasks</h1>
        {canEdit && (
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                setImporting(true);
              }}
            >
              <Icon name="upload" /> Import YAML
            </button>
            <Link className="button primary" href="/researcher/tasks/new">
              <Icon name="plus" /> New task
            </Link>
          </div>
        )}
        <p className="lead">
          The programming tasks studies can use. Each saved change makes a new version; sessions
          keep the version they used.
        </p>
      </div>

      <div className="filters" role="search">
        <label className="search-field">
          <Icon name="search" size={16} />
          <span className="visually-hidden">Search tasks</span>
          <input
            type="search"
            placeholder="Search by title, id or topic"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        </label>
        <label>
          <span className="visually-hidden">Difficulty</span>
          <select
            value={difficulty}
            onChange={(e) => {
              setDifficulty(e.target.value as TaskDifficulty | '');
            }}
          >
            <option value="">Any difficulty</option>
            <option value="easy">easy</option>
            <option value="medium">medium</option>
            <option value="hard">hard</option>
          </select>
        </label>
        <label>
          <span className="visually-hidden">Topic</span>
          <select
            value={tag}
            onChange={(e) => {
              setTag(e.target.value);
            }}
          >
            <option value="">Any topic</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented" role="group" aria-label="Status">
          {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              onClick={() => {
                setStatus(s);
              }}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {error !== undefined && <Alert tone="error">{errorMessage(error)}</Alert>}
      {!data && error === undefined && <TableSkeleton />}
      {data && shown.length === 0 && (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="code" size={26} />
          </span>
          <h2>{filtered || status !== 'active' ? 'No tasks match' : 'No tasks yet'}</h2>
          <p>
            {filtered
              ? 'Try another search or filter.'
              : status === 'archived'
                ? 'Archived tasks appear here.'
                : 'Write a task in the editor, or import one from a YAML file.'}
          </p>
        </div>
      )}
      {shown.length > 0 && (
        <div className="table-card">
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Difficulty</th>
                  <th>Topics</th>
                  <th>Version</th>
                  <th>Check</th>
                  <th className="num">Hints</th>
                  <th className="num">Studies</th>
                  <th className="num">Task sets</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/researcher/tasks/${t.id}`}>{t.title}</Link>
                      {t.status === 'archived' && <span className="tag">archived</span>}
                      <span className="cell-sub">
                        <code>{t.id}</code>
                      </span>
                    </td>
                    <td>
                      <span className="chip" data-difficulty={t.difficulty}>
                        {t.difficulty}
                      </span>
                    </td>
                    <td className="muted">{t.tags.join(', ')}</td>
                    <td className="nowrap">r{t.revision}</td>
                    <td>
                      <TestedPill task={t} />
                    </td>
                    <td className="num">{t.hints}</td>
                    <td className="num">{t.studies}</td>
                    <td className="num">{t.taskSets}</td>
                    <td className="muted nowrap">{new Date(t.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ImportDialog
        open={importing}
        onClose={() => {
          setImporting(false);
        }}
        onImported={(result) => {
          setImporting(false);
          if (result.taskSet?.slug) router.push(`/researcher/task-sets/${result.taskSet.slug}`);
          else if (result.tasks.length === 1 && result.tasks[0])
            router.push(`/researcher/tasks/${result.tasks[0].id}`);
          else reload();
        }}
      />
    </>
  );
}
