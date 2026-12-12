'use client';

import type { Questionnaire, QuestionnaireInput } from '@tunnelma/shared';
import { QUESTIONNAIRE_TEMPLATES, QuestionnaireListResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../../lib/api';
import { blankItem, shownLabel } from '../../../lib/questionnaire';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { ConfirmDialog } from '../../ui/dialog';
import { Icon } from '../../ui/icons';
import { Loading } from '../../ui/spinner';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { QuestionnaireEditor } from './questionnaire-editor';
import { useStudy } from './study-frame';

export const MAX_QUESTIONNAIRES = 20;

const BLANK: QuestionnaireInput = {
  title: 'Questionnaire',
  when: 'post',
  sessions: null,
  instructions: '',
  items: [blankItem('likert', [])],
};

/** What is open for editing: a saved questionnaire, or a new one not saved yet. */
type Editing = { id: string } | { id: null; draft: QuestionnaireInput } | null;

/** The study's questionnaires: asked before or after sessions, or at the end of the study. */
export function StudyQuestionnaires(): ReactNode {
  const { study } = useStudy();
  const canEdit = useCanEdit();
  const { data, error, reload } = useApi(
    `/studies/${study.id}/questionnaires`,
    QuestionnaireListResponse,
  );
  const [editing, setEditing] = useState<Editing>(null);

  if (error !== undefined) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!data) return <Loading>Loading the questionnaires…</Loading>;
  const { questionnaires } = data;
  const sessionCount = study.schedule.length;
  const full = questionnaires.length >= MAX_QUESTIONNAIRES;

  const saved = (): void => {
    setEditing(null);
    reload();
  };

  return (
    <div className="editor-layout">
      {study.openedAt !== null && questionnaires.length > 0 && (
        <Alert tone="info">
          The study is open. Changing a questionnaire’s instructions or items makes a new version;
          answers stay linked to the version that was shown.
        </Alert>
      )}
      {questionnaires.length === 0 && editing === null && (
        <p className="muted">
          No questionnaires yet. Add one below, from a template or from scratch.
        </p>
      )}
      {questionnaires.map((q) =>
        editing?.id === q.id ? (
          <QuestionnaireEditor
            key={q.id}
            questionnaire={q}
            sessionCount={sessionCount}
            onSaved={saved}
            onCancel={() => {
              setEditing(null);
            }}
          />
        ) : (
          <QuestionnaireCard
            key={q.id}
            questionnaire={q}
            canEdit={canEdit && editing === null}
            onEdit={() => {
              setEditing({ id: q.id });
            }}
            onRemoved={reload}
          />
        ),
      )}
      {editing?.id === null && (
        <QuestionnaireEditor
          questionnaire={null}
          initial={editing.draft}
          sessionCount={sessionCount}
          onSaved={saved}
          onCancel={() => {
            setEditing(null);
          }}
        />
      )}
      {canEdit && editing === null && (
        <section className="card section" aria-labelledby="add-questionnaire">
          <header className="card-head">
            <span className="icon-badge">
              <Icon name="plus" size={20} />
            </span>
            <div>
              <h2 id="add-questionnaire">Add a questionnaire</h2>
              <p>
                {full
                  ? `A study can have up to ${String(MAX_QUESTIONNAIRES)} questionnaires.`
                  : 'Start from a template and adjust it, or from an empty questionnaire.'}
              </p>
            </div>
          </header>
          <div className="template-list">
            {QUESTIONNAIRE_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                className="template"
                disabled={full}
                onClick={() => {
                  setEditing({ id: null, draft: template.questionnaire });
                }}
              >
                <strong>{template.name}</strong>
                <span className="muted small">{template.note}</span>
              </button>
            ))}
            <button
              type="button"
              className="template"
              disabled={full}
              onClick={() => {
                setEditing({ id: null, draft: BLANK });
              }}
            >
              <strong>Empty questionnaire</strong>
              <span className="muted small">One scale item to start from.</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function QuestionnaireCard({
  questionnaire: q,
  canEdit,
  onEdit,
  onRemoved,
}: {
  questionnaire: Questionnaire;
  canEdit: boolean;
  onEdit: () => void;
  onRemoved: () => void;
}): ReactNode {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const current = q.versions.at(-1);
  const items = current?.items.length ?? 0;

  const remove = async (): Promise<void> => {
    setBusy(true);
    try {
      await api(`/questionnaires/${q.id}`, { method: 'DELETE' });
      toast(`${q.title} removed`);
      onRemoved();
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  return (
    <section className="card section" aria-labelledby={`q-${q.id}`} data-testid="questionnaire">
      <header className="card-head">
        <span className="icon-badge">
          <Icon name="list" size={20} />
        </span>
        <div>
          <h2 id={`q-${q.id}`}>{q.title}</h2>
          <p>
            {shownLabel(q)} · {items} {items === 1 ? 'item' : 'items'}
            {current && current.version > 1 && ` · version ${String(current.version)}`}
          </p>
        </div>
        {canEdit && (
          <div className="actions">
            <button type="button" className="ghost small" onClick={onEdit}>
              <Icon name="edit" size={16} /> Edit
            </button>
            <button
              type="button"
              className="ghost small danger-text"
              onClick={() => {
                setProblem(null);
                setConfirm(true);
              }}
            >
              <Icon name="trash" size={16} /> Remove
            </button>
          </div>
        )}
      </header>
      {problem && <Alert tone="error">{problem}</Alert>}
      <ConfirmDialog
        open={confirm}
        title={`Remove ${q.title}?`}
        icon="trash"
        tone="bad"
        kind="danger"
        confirmLabel="Remove"
        busyLabel="Removing…"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => {
          setConfirm(false);
        }}
      >
        <p>
          Participants will no longer be asked it. A questionnaire that has been answered can’t be
          removed.
        </p>
      </ConfirmDialog>
    </section>
  );
}
