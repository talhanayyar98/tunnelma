'use client';

import type { TaskListItem, TaskSetListItem } from '@tunnelma/shared';
import { TaskListResponse, TaskSetResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../../lib/api';
import { useApi } from '../../../lib/use-api';
import { useBeforeUnload } from '../../../lib/use-before-unload';
import { Alert } from '../../ui/alert';
import { ConfirmDialog } from '../../ui/dialog';
import { Icon } from '../../ui/icons';
import { Loading, Spinner } from '../../ui/spinner';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { TestedPill } from '../tasks/task-list';

interface Draft {
  title: string;
  description: string;
  taskIds: string[];
}

const EMPTY: Draft = { title: '', description: '', taskIds: [] };
/** A set holds at most this many tasks (the API's limit). */
const MAX_TASKS = 50;

function draftOf(set: TaskSetListItem): Draft {
  return { title: set.title, description: set.description, taskIds: [...set.taskIds] };
}

function same(a: Draft, b: Draft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** A task set to edit (`id`), or a new one (`id` null). */
export function TaskSetEditor({ id }: { id: string | null }): ReactNode {
  const tasks = useApi('/tasks?status=all', TaskListResponse);
  if (tasks.error !== undefined) return <Alert tone="error">{errorMessage(tasks.error)}</Alert>;
  if (!tasks.data) return <Loading>Loading the tasks…</Loading>;
  return id === null ? (
    <Editor saved={null} tasks={tasks.data.tasks} />
  ) : (
    <ExistingSet id={id} tasks={tasks.data.tasks} />
  );
}

/** A saved set; `id` is its slug, or its id in older links, which then show the slug. */
function ExistingSet({ id, tasks }: { id: string; tasks: TaskListItem[] }): ReactNode {
  const router = useRouter();
  const { data, error } = useApi(`/task-sets/${id}`, TaskSetResponse);
  const slug = data?.taskSet.slug;
  useEffect(() => {
    if (slug && slug !== id) router.replace(`/researcher/task-sets/${slug}`);
  }, [slug, id, router]);
  if (error !== undefined) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!data) return <Loading>Loading the task set…</Loading>;
  return <Editor key={data.taskSet.updatedAt} saved={data.taskSet} tasks={tasks} />;
}

function Editor({
  saved: initial,
  tasks,
}: {
  saved: TaskSetListItem | null;
  tasks: TaskListItem[];
}): ReactNode {
  const router = useRouter();
  const toast = useToast();
  const canEdit = useCanEdit();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => (initial ? draftOf(initial) : EMPTY));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [question, setQuestion] = useState<'discard' | 'archive' | null>(null);

  const isNew = saved === null;
  const base = saved ? draftOf(saved) : EMPTY;
  const dirty = !same(base, draft);
  useBeforeUnload(canEdit && dirty);
  const archived = saved?.archivedAt != null;
  const locked = !canEdit || saving || archived;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const q = query.trim().toLowerCase();
  const addable = tasks.filter(
    (t) =>
      t.status === 'active' &&
      !draft.taskIds.includes(t.id) &&
      (q === '' || [t.title, t.id, ...t.tags].some((text) => text.toLowerCase().includes(q))),
  );

  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setDraft((d) => ({ ...d, [key]: value }));
    setProblem(null);
  };
  const move = (index: number, by: number): void => {
    const next = [...draft.taskIds];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    set('taskIds', next);
  };

  const save = async (): Promise<void> => {
    if (draft.title.trim() === '') {
      setProblem('Give the task set a title.');
      return;
    }
    setSaving(true);
    try {
      const body = { ...draft, title: draft.title.trim() };
      const { taskSet } = saved
        ? await api(`/task-sets/${saved.id}`, { method: 'PUT', body, schema: TaskSetResponse })
        : await api('/task-sets', { method: 'POST', body, schema: TaskSetResponse });
      toast(isNew ? 'Task set created' : 'Task set saved');
      if (isNew) {
        router.replace(`/researcher/task-sets/${taskSet.slug}`);
        return;
      }
      setSaved(taskSet);
      setDraft(draftOf(taskSet));
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };

  const archive = async (action: 'archive' | 'restore'): Promise<void> => {
    if (!saved) return;
    setSaving(true);
    try {
      const { taskSet } = await api(`/task-sets/${saved.id}/${action}`, {
        method: 'POST',
        schema: TaskSetResponse,
      });
      setSaved(taskSet);
      toast(action === 'archive' ? 'Task set archived' : 'Task set restored');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
      setQuestion(null);
    }
  };

  const title = saved ? saved.title : draft.title.trim() || 'New task set';

  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/researcher/task-sets">Task sets</Link>
          </li>
          <li aria-current="page">{title}</li>
        </ol>
      </nav>
      <div className="title-row">
        <h1>{title}</h1>
        {archived && <span className="tag">archived</span>}
        {saved && (
          <div className="actions">
            <a className="button" href={`/api/task-sets/${saved.id}/yaml`} download>
              <Icon name="download" /> YAML with its tasks
            </a>
            {canEdit &&
              (archived ? (
                <button type="button" disabled={saving} onClick={() => void archive('restore')}>
                  <Icon name="undo" /> Restore
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setQuestion('archive');
                  }}
                >
                  <Icon name="archive" /> Archive
                </button>
              ))}
          </div>
        )}
        {saved && saved.studies > 0 && (
          <p className="lead">
            Used in {saved.studies} {saved.studies === 1 ? 'study' : 'studies'}. A study fixes its
            task versions when it opens; later changes here don’t change an open study.
          </p>
        )}
      </div>

      <form
        className="editor-layout"
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty && !saving) void save();
        }}
      >
        {archived && (
          <Alert tone="info" title="This task set is archived">
            Studies that use it keep it, but it is not offered for new sessions. Restore it to edit
            it.
          </Alert>
        )}
        <section className="card section" aria-labelledby="set-details">
          <header className="card-head">
            <span className="icon-badge">
              <Icon name="edit" size={20} />
            </span>
            <div>
              <h2 id="set-details">Task set</h2>
              <p>A title and notes for researchers</p>
            </div>
          </header>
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
              Notes (for researchers)
              <textarea
                rows={3}
                maxLength={2_000}
                value={draft.description}
                onChange={(e) => {
                  set('description', e.target.value);
                }}
              />
            </label>
          </fieldset>
        </section>

        <section className="card section" aria-labelledby="set-tasks">
          <header className="card-head">
            <span className="icon-badge">
              <Icon name="list" size={20} />
            </span>
            <div>
              <h2 id="set-tasks">Tasks</h2>
              <p>{draft.taskIds.length} in this set, given to students in this order</p>
            </div>
          </header>
          <fieldset disabled={locked} className="section-body">
            {draft.taskIds.length === 0 && (
              <Alert tone="warning">No tasks yet: add some from the library below.</Alert>
            )}
            {draft.taskIds.length > 0 && (
              <ol className="task-order">
                {draft.taskIds.map((taskId, i) => {
                  const task = byId.get(taskId);
                  const name = task?.title ?? taskId;
                  return (
                    <li key={taskId}>
                      <span className="task-index" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="task-name">
                        <Link href={`/researcher/tasks/${taskId}`}>{name}</Link>
                        <code className="code-chip">{taskId}</code>
                        {task && <TestedPill task={task} />}
                        {task?.status === 'archived' && <span className="tag">archived</span>}
                      </span>
                      <span className="task-actions">
                        <button
                          type="button"
                          className="ghost icon-only"
                          aria-label={`Move ${name} up`}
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
                          aria-label={`Move ${name} down`}
                          disabled={i === draft.taskIds.length - 1}
                          onClick={() => {
                            move(i, 1);
                          }}
                        >
                          <Icon name="arrow-down" size={16} />
                        </button>
                        <button
                          type="button"
                          className="ghost icon-only remove"
                          aria-label={`Remove ${name}`}
                          onClick={() => {
                            set(
                              'taskIds',
                              draft.taskIds.filter((t) => t !== taskId),
                            );
                          }}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
            <div className="subsection">
              <p className="subsection-title">Task library</p>
              <label className="search-field">
                <Icon name="search" size={16} />
                <span className="visually-hidden">Search the library</span>
                <input
                  type="search"
                  placeholder="Search by title, id or topic"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                  }}
                />
              </label>
              {addable.length === 0 ? (
                <p className="muted">
                  {q === '' ? 'Every task in the library is in this set.' : 'No task matches.'}
                </p>
              ) : (
                <div className="task-library">
                  {addable.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="add-chip"
                      disabled={draft.taskIds.length >= MAX_TASKS}
                      onClick={() => {
                        set('taskIds', [...draft.taskIds, t.id]);
                      }}
                    >
                      <Icon name="plus" size={14} /> {t.title}{' '}
                      <span className="chip" data-difficulty={t.difficulty}>
                        {t.difficulty}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </fieldset>
        </section>

        {problem && <Alert tone="error">{problem}</Alert>}

        {canEdit && !archived && (
          <div className="save-bar" data-dirty={dirty}>
            <span className="save-state" role="status">
              {dirty ? (
                <>
                  <i className="dot" aria-hidden="true" />{' '}
                  {isNew ? 'Not saved yet' : 'Unsaved changes'}
                </>
              ) : (
                <>
                  <Icon name="check" size={16} />{' '}
                  {isNew ? 'Nothing to save yet' : 'All changes saved'}
                </>
              )}
            </span>
            {dirty && !isNew && (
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
              {saving ? 'Saving…' : isNew ? 'Create task set' : 'Save changes'}
            </button>
          </div>
        )}
      </form>

      <ConfirmDialog
        open={question === 'discard'}
        title="Undo your changes?"
        icon="undo"
        kind="danger"
        confirmLabel="Undo changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setDraft(base);
          setProblem(null);
          setQuestion(null);
        }}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>Everything you changed since the last save goes back to how it was.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'archive'}
        title="Archive the task set?"
        icon="archive"
        confirmLabel="Archive"
        busyLabel="Archiving…"
        busy={saving}
        onConfirm={() => void archive('archive')}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          Studies that use it keep it, but it is no longer offered for new sessions. You can restore
          it at any time.
        </p>
      </ConfirmDialog>
    </>
  );
}
