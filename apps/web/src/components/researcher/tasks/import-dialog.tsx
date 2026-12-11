'use client';

import type { TaskImportOutcome } from '@tunnelma/shared';
import { TaskImportResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, problemText } from '../../../lib/api';
import { Alert } from '../../ui/alert';
import { Dialog } from '../../ui/dialog';
import { Spinner } from '../../ui/spinner';
import { useToast } from '../../ui/toast';

const OUTCOME: Record<TaskImportOutcome, string> = {
  new_task: 'new task',
  new_version: 'new version',
  unchanged: 'unchanged',
};

/** The longest file accepted: the API takes up to 900,000 characters. */
const MAX_CHARS = 900_000;

/**
 * Imports a task file (`*.task.yaml`) or a task set file with its tasks. The file is checked first
 * (a dry run), and only imported when the researcher confirms what will change.
 */
export function ImportDialog({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (result: TaskImportResponse) => void;
}): ReactNode {
  return open ? <OpenImport onClose={onClose} onImported={onImported} /> : null;
}

function OpenImport({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (result: TaskImportResponse) => void;
}): ReactNode {
  const toast = useToast();
  const [yaml, setYaml] = useState('');
  const [preview, setPreview] = useState<TaskImportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const change = (text: string): void => {
    setYaml(text);
    setPreview(null);
    setProblem(null);
  };

  const readFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (file.size > MAX_CHARS * 4) {
      setProblem('This file is too large to be a task file.');
      return;
    }
    change(await file.text());
  };

  const send = async (dryRun: boolean): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api('/tasks/import', {
        method: 'POST',
        body: { yaml, dryRun },
        schema: TaskImportResponse,
      });
      if (dryRun) {
        setPreview(result);
      } else {
        const changed = result.tasks.filter((t) => t.outcome !== 'unchanged').length;
        toast(
          result.taskSet
            ? `Imported the task set “${result.taskSet.title}”`
            : `Imported ${String(changed)} ${changed === 1 ? 'task' : 'tasks'}`,
        );
        onImported(result);
      }
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setBusy(false);
    }
  };

  const changes = preview?.tasks.filter((t) => t.outcome !== 'unchanged').length ?? 0;

  return (
    <Dialog
      open
      size="wide"
      title="Import from YAML"
      icon="upload"
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {preview ? (
            <button
              type="button"
              className="primary"
              disabled={busy || (changes === 0 && !preview.taskSet)}
              onClick={() => void send(false)}
            >
              {busy && <Spinner />}
              {preview.taskSet
                ? 'Import the task set'
                : `Import ${String(changes)} ${changes === 1 ? 'task' : 'tasks'}`}
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={busy || yaml.trim() === ''}
              onClick={() => void send(true)}
            >
              {busy && <Spinner />}
              Check the file
            </button>
          )}
        </>
      }
    >
      <div className="stack">
        <p>
          A task file (<code>*.task.yaml</code>) or a task set file with its tasks, as Tunnelma
          exports them. Nothing changes until you have checked the file and confirmed.
        </p>
        <label>
          File
          <input
            type="file"
            accept=".yaml,.yml,application/yaml,text/yaml"
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
        </label>
        <label>
          Or paste the YAML
          <textarea
            rows={10}
            className="mono"
            spellCheck={false}
            maxLength={MAX_CHARS}
            value={yaml}
            onChange={(e) => {
              change(e.target.value);
            }}
          />
        </label>
        {problem && <Alert tone="error">{problem}</Alert>}
        {preview && (
          <div className="subsection" role="status">
            <p className="subsection-title">What the import does</p>
            {preview.taskSet && (
              <p>
                Creates the task set <strong>{preview.taskSet.title}</strong> with{' '}
                {preview.tasks.length} {preview.tasks.length === 1 ? 'task' : 'tasks'}.
              </p>
            )}
            <ul className="import-list">
              {preview.tasks.map((t) => (
                <li key={t.id}>
                  <span>
                    {t.title} <code className="code-chip">{t.id}</code>
                  </span>
                  <span className="pill" data-tone={t.outcome === 'unchanged' ? undefined : 'info'}>
                    {OUTCOME[t.outcome]}
                  </span>
                </li>
              ))}
            </ul>
            {preview.tasks.some((t) => t.outcome === 'new_version') && (
              <p className="field-hint">
                A new version does not change studies that have fixed their task versions.
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
