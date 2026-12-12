'use client';

import type { TaskDifficulty } from '@tunnelma/shared';
import { HINTS_MAX, TaskDetailResponse, TaskListResponse } from '@tunnelma/shared';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../../lib/api';
import { sharedRunner } from '../../../lib/runner/shared';
import type { TaskCheck } from '../../../lib/tasks/check-task';
import { checkTask } from '../../../lib/tasks/check-task';
import type { DraftField, TaskDraft } from '../../../lib/tasks/draft';
import {
  codeKey,
  copyOf,
  draftOf,
  draftProblems,
  inputOf,
  NEW_TASK,
  sameTask,
  slugOf,
} from '../../../lib/tasks/draft';
import { useApi } from '../../../lib/use-api';
import { useBeforeUnload } from '../../../lib/use-before-unload';
import { Markdown } from '../../markdown';
import { Alert } from '../../ui/alert';
import { ConfirmDialog } from '../../ui/dialog';
import { Icon } from '../../ui/icons';
import type { IconName } from '../../ui/icons';
import { Loading, Spinner } from '../../ui/spinner';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { TestedPill } from './task-list';
import { TaskPreview } from './task-preview';

const CodeField = dynamic(() => import('../../editor/code-field'), {
  ssr: false,
  loading: () => (
    <div className="code-field loading">
      <Loading>Loading the editor…</Loading>
    </div>
  ),
});

/** An existing task, from `/researcher/tasks/<id>`. */
export function TaskEditorPage({ id }: { id: string }): ReactNode {
  const { data, error } = useApi(`/tasks/${id}`, TaskDetailResponse);
  if (error !== undefined) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!data) return <Loading>Loading the task…</Loading>;
  return <TaskEditor key={data.task.updatedAt} detail={data} initial={draftOf(data.task)} />;
}

/** A new task: empty, or a copy of the task `from`. */
export function NewTaskPage({ from }: { from: string | null }): ReactNode {
  return from ? <CopyTask from={from} /> : <TaskEditor detail={null} initial={NEW_TASK} />;
}

function CopyTask({ from }: { from: string }): ReactNode {
  const source = useApi(`/tasks/${from}`, TaskDetailResponse);
  const all = useApi('/tasks?status=all', TaskListResponse);
  const error = source.error ?? all.error;
  if (error !== undefined) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!source.data || !all.data) return <Loading>Copying the task…</Loading>;
  const taken = new Set(all.data.tasks.map((t) => t.id));
  return <TaskEditor detail={null} initial={copyOf(source.data.task, taken)} />;
}

type Question = 'discard' | 'delete' | 'archive';

function TaskEditor({
  detail,
  initial,
}: {
  detail: TaskDetailResponse | null;
  initial: TaskDraft;
}): ReactNode {
  const router = useRouter();
  const toast = useToast();
  const canEdit = useCanEdit();
  const [saved, setSaved] = useState(detail);
  const [draft, setDraft] = useState(initial);
  const [idTouched, setIdTouched] = useState(initial.id !== '');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<{ key: string; result: TaskCheck } | null>(null);

  const isNew = saved === null;
  const base = saved ? draftOf(saved.task) : initial;
  const dirty = isNew || !sameTask(base, draft);
  useBeforeUnload(canEdit && (isNew ? !sameTask(initial, draft) : dirty));
  const problems = draftProblems(draft);
  const locked = !canEdit || saving || saved?.task.status === 'archived';
  const checkCurrent = check !== null && check.key === codeKey(draft);

  const set = <K extends keyof TaskDraft>(key: K, value: TaskDraft[K]): void => {
    setDraft((d) => ({ ...d, [key]: value }));
    setProblem(null);
  };

  /** Records that the saved version passed, if the check ran on the code it has. */
  const recordTested = async (current: TaskDetailResponse): Promise<TaskDetailResponse> => {
    const { task } = current;
    if (!check?.result.ok || check.key !== codeKey(draftOf(task))) return current;
    if (task.testedVersion === task.version) return current;
    return api(`/tasks/${task.id}/tested`, {
      method: 'POST',
      body: { version: task.version },
      schema: TaskDetailResponse,
    });
  };

  const save = async (): Promise<void> => {
    if (Object.keys(problems).length > 0) {
      setShowProblems(true);
      setProblem('Some fields need attention before the task can be saved.');
      return;
    }
    setSaving(true);
    try {
      const input = inputOf(draft);
      const result = saved
        ? await api(`/tasks/${saved.task.id}`, {
            method: 'PUT',
            body: input,
            schema: TaskDetailResponse,
          })
        : await api('/tasks', { method: 'POST', body: input, schema: TaskDetailResponse });
      const after = await recordTested(result);
      const madeVersion = saved?.task.version !== after.task.version;
      toast(
        isNew
          ? 'Task created'
          : madeVersion
            ? `Saved as revision ${String(after.task.revision)}`
            : 'Task saved',
      );
      if (isNew) {
        router.replace(`/researcher/tasks/${after.task.id}`);
        return;
      }
      setSaved(after);
      setDraft(draftOf(after.task));
      setShowProblems(false);
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };

  const runCheck = async (): Promise<void> => {
    const key = codeKey(draft);
    const wasDirty = dirty;
    setChecking(true);
    setProblem(null);
    try {
      const runner = sharedRunner();
      await runner.ready();
      const result = await checkTask(runner, draft);
      setCheck({ key, result });
      if (
        result.ok &&
        saved &&
        !wasDirty &&
        canEdit &&
        saved.task.testedVersion !== saved.task.version
      ) {
        setSaved(
          await api(`/tasks/${saved.task.id}/tested`, {
            method: 'POST',
            body: { version: saved.task.version },
            schema: TaskDetailResponse,
          }),
        );
      }
    } catch (e) {
      setProblem(`The check could not run: ${errorMessage(e)}`);
    } finally {
      setChecking(false);
    }
  };

  const act = async (action: 'archive' | 'restore' | 'delete'): Promise<void> => {
    if (!saved) return;
    setBusy(true);
    try {
      if (action === 'delete') {
        await api(`/tasks/${saved.task.id}`, { method: 'DELETE' });
        toast('Task deleted');
        router.push('/researcher/tasks');
        return;
      }
      const after = await api(`/tasks/${saved.task.id}/${action}`, {
        method: 'POST',
        schema: TaskDetailResponse,
      });
      setSaved(after);
      toast(action === 'archive' ? 'Task archived' : 'Task restored');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setBusy(false);
      setQuestion(null);
    }
  };

  const fieldError = (field: DraftField): string | undefined =>
    showProblems ? problems[field] : undefined;
  const title = saved ? saved.task.title : draft.title.trim() || 'New task';
  const used = saved ? saved.usage.sessions + saved.usage.studies + saved.usage.taskSets : 0;

  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/researcher/tasks">Tasks</Link>
          </li>
          <li aria-current="page">{title}</li>
        </ol>
      </nav>
      <div className="title-row">
        <h1>{title}</h1>
        {saved && (
          <>
            <span className="pill" data-tone="info">
              r{saved.task.revision}
            </span>
            {saved.task.status === 'archived' && <span className="tag">archived</span>}
          </>
        )}
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              setPreviewing(true);
            }}
          >
            <Icon name="eye" /> Preview
          </button>
          {saved && (
            <a className="button" href={`/api/tasks/${saved.task.id}/yaml`} download>
              <Icon name="download" /> YAML
            </a>
          )}
        </div>
      </div>

      <div className="task-editor">
        <form
          className="editor-layout"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (canEdit && dirty && !saving) void save();
          }}
        >
          {saved?.task.status === 'archived' && (
            <Alert tone="info" title="This task is archived">
              Studies that use it keep it, but it is not offered for new ones. Restore it to edit
              it.
            </Alert>
          )}

          <Section icon="edit" title="Task" hint="What researchers and students call it">
            <fieldset disabled={locked} className="section-body">
              <Field label="Title" error={fieldError('title')}>
                {(props) => (
                  <input
                    {...props}
                    maxLength={120}
                    value={draft.title}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraft((d) => ({
                        ...d,
                        title: value,
                        id: isNew && !idTouched ? slugOf(value) : d.id,
                      }));
                      setProblem(null);
                    }}
                  />
                )}
              </Field>
              <div className="row">
                {isNew ? (
                  <Field
                    label="Id"
                    error={fieldError('id')}
                    hint="Names the task in files and exports. It can’t change after saving."
                  >
                    {(props) => (
                      <input
                        {...props}
                        className="mono"
                        maxLength={64}
                        spellCheck={false}
                        value={draft.id}
                        onChange={(e) => {
                          setIdTouched(true);
                          set('id', e.target.value);
                        }}
                      />
                    )}
                  </Field>
                ) : (
                  <div className="readonly-field">
                    <span>Id</span>
                    <code className="code-chip">{draft.id}</code>
                  </div>
                )}
                <label>
                  Difficulty
                  <select
                    value={draft.difficulty}
                    onChange={(e) => {
                      set('difficulty', e.target.value as TaskDifficulty);
                    }}
                  >
                    <option value="easy">easy</option>
                    <option value="medium">medium</option>
                    <option value="hard">hard</option>
                  </select>
                </label>
                <label>
                  Language
                  <select value="python" disabled>
                    <option value="python">Python</option>
                  </select>
                </label>
              </div>
              <Field
                label="Topics"
                error={fieldError('tags')}
                hint="Separated by commas, such as loops, strings."
              >
                {(props) => (
                  <input
                    {...props}
                    value={draft.tags}
                    onChange={(e) => {
                      set('tags', e.target.value);
                    }}
                  />
                )}
              </Field>
            </fieldset>
          </Section>

          <Section
            icon="book"
            title="Description"
            hint="Markdown, shown to students beside the editor"
          >
            <fieldset disabled={locked} className="section-body">
              <div className="md-split">
                <Field label="Markdown" error={fieldError('prompt')}>
                  {(props) => (
                    <textarea
                      {...props}
                      rows={14}
                      className="mono"
                      maxLength={20_000}
                      value={draft.prompt}
                      onChange={(e) => {
                        set('prompt', e.target.value);
                      }}
                    />
                  )}
                </Field>
                <div className="md-preview" aria-label="How students see the description">
                  <span>Preview</span>
                  <Markdown>{draft.prompt}</Markdown>
                </div>
              </div>
            </fieldset>
          </Section>

          <Section icon="code" title="Code" hint="What students start with, and a solution">
            <div className="section-body">
              <CodeBlock
                label="Starter code"
                hint="Students start with this in the editor."
                value={draft.starterCode}
                readOnly={locked}
                onChange={(v) => {
                  set('starterCode', v);
                }}
              />
              <CodeBlock
                label="Reference solution"
                hint="Never shown to students. “Test this task” checks it passes every test. Changing only the solution makes no new version."
                value={draft.solution}
                readOnly={locked}
                onChange={(v) => {
                  set('solution', v);
                }}
              />
            </div>
          </Section>

          <Section icon="beaker" title="Tests" hint="Run each time a student runs their code">
            <div className="section-body">
              <CodeBlock
                label="Hidden tests"
                hint="Functions named test_… that use assert. They run after the student’s code and can call its functions."
                error={fieldError('tests')}
                value={draft.tests}
                readOnly={locked}
                onChange={(v) => {
                  set('tests', v);
                }}
              />
              <CodeBlock
                label="Example tests (optional)"
                hint="Students can read these under the description. They run together with the hidden tests."
                value={draft.exampleTests}
                minLines={3}
                readOnly={locked}
                onChange={(v) => {
                  set('exampleTests', v);
                }}
              />
            </div>
          </Section>

          <Section
            icon="sparkles"
            title="Scripted hints"
            hint="Given one at a time, in this order, in conditions with scripted support"
          >
            <fieldset disabled={locked} className="section-body">
              <HintList
                hints={draft.hints}
                error={fieldError('hints')}
                onChange={(hints) => {
                  set('hints', hints);
                }}
              />
            </fieldset>
          </Section>

          {problem && <Alert tone="error">{problem}</Alert>}

          {canEdit && saved?.task.status !== 'archived' && (
            <div className="save-bar" data-dirty={dirty}>
              <span className="save-state" role="status">
                {isNew ? (
                  <>
                    <i className="dot" aria-hidden="true" /> Not saved yet
                  </>
                ) : dirty ? (
                  <>
                    <i className="dot" aria-hidden="true" /> Unsaved changes
                  </>
                ) : (
                  <>
                    <Icon name="check" size={16} /> All changes saved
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
                {saving ? 'Saving…' : isNew ? 'Create task' : 'Save changes'}
              </button>
            </div>
          )}
        </form>

        <aside className="task-aside">
          <CheckPanel
            check={check}
            current={checkCurrent}
            checking={checking}
            saved={saved}
            dirty={dirty}
            onRun={() => void runCheck()}
          />

          {saved && (
            <section className="card side-card" aria-labelledby="versions-title">
              <h2 id="versions-title">Versions</h2>
              <ol className="version-list">
                {saved.versions.map((v) => (
                  <li key={v.version} data-current={v.version === saved.task.version}>
                    <div className="version-head">
                      <strong>r{v.revision}</strong>
                      {v.version === saved.task.version && <span className="tag">current</span>}
                      <a
                        className="version-yaml"
                        href={`/api/tasks/${saved.task.id}/yaml?version=${v.version}`}
                        download
                        aria-label={`Download revision ${String(v.revision)} as YAML`}
                      >
                        <Icon name="download" size={14} />
                      </a>
                    </div>
                    <span className="cell-sub">
                      {new Date(v.createdAt).toLocaleString()} · {v.createdBy ?? 'bundled'}
                    </span>
                    {v.studies.length > 0 && (
                      <span className="version-studies">
                        Used in{' '}
                        {v.studies.map((s, i) => (
                          <span key={s.id}>
                            {i > 0 && ', '}
                            <Link href={`/researcher/studies/${s.slug}`}>{s.title}</Link>
                          </span>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {saved && (
            <section className="card side-card" aria-labelledby="usage-title">
              <h2 id="usage-title">Used by</h2>
              <dl className="usage">
                <div>
                  <dt>Studies</dt>
                  <dd>{saved.usage.studies}</dd>
                </div>
                <div>
                  <dt>Task sets</dt>
                  <dd>{saved.usage.taskSets}</dd>
                </div>
                <div>
                  <dt>Sessions</dt>
                  <dd>{saved.usage.sessions}</dd>
                </div>
              </dl>
              {canEdit && (
                <div className="side-actions">
                  <button
                    type="button"
                    className="small"
                    disabled={dirty}
                    title={dirty ? 'Save or undo your changes first.' : undefined}
                    onClick={() => {
                      router.push(`/researcher/tasks/new?from=${saved.task.id}`);
                    }}
                  >
                    <Icon name="copy" size={16} /> Duplicate
                  </button>
                  {saved.task.status === 'active' ? (
                    <button
                      type="button"
                      className="small"
                      disabled={busy}
                      onClick={() => {
                        setQuestion('archive');
                      }}
                    >
                      <Icon name="archive" size={16} /> Archive
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="small"
                      disabled={busy}
                      onClick={() => void act('restore')}
                    >
                      <Icon name="undo" size={16} /> Restore
                    </button>
                  )}
                  <button
                    type="button"
                    className="small danger-text"
                    disabled={busy || used > 0}
                    title={used > 0 ? 'Only a task nothing has used can be deleted.' : undefined}
                    onClick={() => {
                      setQuestion('delete');
                    }}
                  >
                    <Icon name="trash" size={16} /> Delete
                  </button>
                </div>
              )}
              {canEdit && used > 0 && (
                <p className="field-hint">
                  Only a task that no study, session or task set has used can be deleted; this one
                  can be archived.
                </p>
              )}
            </section>
          )}
        </aside>
      </div>

      {previewing && (
        <TaskPreview
          task={inputOf(draft)}
          onClose={() => {
            setPreviewing(false);
          }}
        />
      )}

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
          setShowProblems(false);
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
        title="Archive the task?"
        icon="archive"
        confirmLabel="Archive"
        busyLabel="Archiving…"
        busy={busy}
        onConfirm={() => void act('archive')}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          Studies and task sets that use it keep it, but it is no longer offered for new ones. You
          can restore it at any time.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'delete'}
        title="Delete the task?"
        icon="trash"
        tone="bad"
        kind="danger"
        confirmLabel="Delete the task"
        busyLabel="Deleting…"
        busy={busy}
        onConfirm={() => void act('delete')}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          The task and all its versions are deleted. This can’t be undone; download it as YAML first
          if you may need it again.
        </p>
      </ConfirmDialog>
    </>
  );
}

/** "Test this task", and what the last check found. */
function CheckPanel({
  check,
  current,
  checking,
  saved,
  dirty,
  onRun,
}: {
  check: { key: string; result: TaskCheck } | null;
  current: boolean;
  checking: boolean;
  saved: TaskDetailResponse | null;
  dirty: boolean;
  onRun: () => void;
}): ReactNode {
  const result = check?.result;
  const solutionTests = result?.solution?.tests ?? [];
  return (
    <section className="card side-card" aria-labelledby="check-title">
      <h2 id="check-title">Test this task</h2>
      <p className="field-hint">
        Runs the reference solution, which must pass every test, and the starter code, which must
        fail at least one.
      </p>
      {saved && (
        <p className="check-state">
          Revision {saved.task.revision}: <TestedPill task={saved.task} />
        </p>
      )}
      <button type="button" className="accent" disabled={checking} onClick={onRun}>
        {checking ? <Spinner /> : <Icon name="play" size={16} />}
        {checking ? 'Testing… (Python starts the first time)' : 'Test this task'}
      </button>
      {result && (
        <div className="check-result" role="status" data-ok={result.ok} data-current={current}>
          <ul>
            <li data-ok={result.solutionPasses}>
              <Icon name={result.solutionPasses ? 'check-circle' : 'x-circle'} size={16} />
              Solution passes {solutionTests.filter((t) => t.passed).length} of{' '}
              {solutionTests.length} tests
            </li>
            <li data-ok={result.starterFails}>
              <Icon name={result.starterFails ? 'check-circle' : 'x-circle'} size={16} />
              Starter code leaves something to solve
            </li>
          </ul>
          {result.problems.length > 0 && (
            <Alert tone="warning">
              {result.problems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </Alert>
          )}
          {!current && <p className="field-hint">The code changed after this check: test again.</p>}
          {current && result.ok && dirty && (
            <p className="field-hint">Passed. Saving records that this version passed.</p>
          )}
        </div>
      )}
    </section>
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
  const id = useId();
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

interface ControlProps {
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
}

/** A labelled control with an optional hint and an error under it. */
function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error: string | undefined;
  children: (props: ControlProps) => ReactNode;
}): ReactNode {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        'aria-invalid': error !== undefined,
        'aria-describedby': described || undefined,
      })}
      {hint && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          <Icon name="alert" size={14} /> {error}
        </p>
      )}
    </div>
  );
}

/** A Monaco code field with a heading, a hint and an error. */
function CodeBlock({
  label,
  hint,
  error,
  value,
  minLines,
  readOnly,
  onChange,
}: {
  label: string;
  hint: string;
  error?: string | undefined;
  value: string;
  minLines?: number;
  readOnly: boolean;
  onChange: (value: string) => void;
}): ReactNode {
  return (
    <div className="field code-block" data-invalid={error !== undefined}>
      <span className="field-label">{label}</span>
      <p className="field-hint">{hint}</p>
      <CodeField
        label={label}
        value={value}
        readOnly={readOnly}
        onChange={onChange}
        {...(minLines !== undefined && { minLines })}
      />
      {error && (
        <p className="field-error">
          <Icon name="alert" size={14} /> {error}
        </p>
      )}
    </div>
  );
}

/** The scripted hints, in order: each can be moved, removed or edited. */
function HintList({
  hints,
  error,
  onChange,
}: {
  hints: string[];
  error: string | undefined;
  onChange: (hints: string[]) => void;
}): ReactNode {
  const move = (index: number, by: number): void => {
    const next = [...hints];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    onChange(next);
  };
  return (
    <div className="hint-list">
      {hints.length === 0 && (
        <p className="muted">
          No hints yet. Without hints, conditions with scripted support give this task none.
        </p>
      )}
      <ol>
        {hints.map((hint, i) => (
          <li key={i}>
            <span className="task-index" aria-hidden="true">
              {i + 1}
            </span>
            <textarea
              rows={2}
              maxLength={1_000}
              aria-label={`Hint ${String(i + 1)} (Markdown)`}
              value={hint}
              onChange={(e) => {
                onChange(hints.map((h, j) => (j === i ? e.target.value : h)));
              }}
            />
            <span className="task-actions">
              <button
                type="button"
                className="ghost icon-only"
                aria-label={`Move hint ${String(i + 1)} up`}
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
                aria-label={`Move hint ${String(i + 1)} down`}
                disabled={i === hints.length - 1}
                onClick={() => {
                  move(i, 1);
                }}
              >
                <Icon name="arrow-down" size={16} />
              </button>
              <button
                type="button"
                className="ghost icon-only remove"
                aria-label={`Remove hint ${String(i + 1)}`}
                onClick={() => {
                  onChange(hints.filter((_, j) => j !== i));
                }}
              >
                <Icon name="trash" size={16} />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="small"
        disabled={hints.length >= HINTS_MAX}
        onClick={() => {
          onChange([...hints, '']);
        }}
      >
        <Icon name="plus" size={16} /> Add a hint
      </button>
      {error && (
        <p className="field-error">
          <Icon name="alert" size={14} /> {error}
        </p>
      )}
    </div>
  );
}
