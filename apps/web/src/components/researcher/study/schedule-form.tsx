'use client';

import type { ScheduledSessionInput } from '@tunnelma/shared';
import {
  StudyResponse,
  TaskListResponse,
  TaskSetListResponse,
  TaskVersionsResponse,
} from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, problemText } from '../../../lib/api';
import { useApi } from '../../../lib/use-api';
import { useBeforeUnload } from '../../../lib/use-before-unload';
import { Alert } from '../../ui/alert';
import { ConfirmDialog } from '../../ui/dialog';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { SaveBar, Section } from './form-parts';
import { ScheduleEditor, scheduleInput } from './schedule-editor';
import { useStudy } from './study-frame';

/** The study's sessions, their task sets and when each opens. */
export function StudySchedule(): ReactNode {
  const canEdit = useCanEdit();
  const toast = useToast();
  const { study, setStudy } = useStudy();
  const tasks = useApi('/tasks', TaskListResponse);
  const taskSets = useApi('/task-sets', TaskSetListResponse);
  const [draft, setDraft] = useState<ScheduledSessionInput[]>(() => scheduleInput(study.schedule));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [question, setQuestion] = useState<'discard' | 'newer-versions' | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(scheduleInput(study.schedule));
  useBeforeUnload(dirty);

  const save = async (): Promise<void> => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const { study: saved } = await api(`/studies/${study.id}`, {
        method: 'PATCH',
        body: { schedule: draft },
        schema: StudyResponse,
      });
      setStudy(saved);
      setDraft(scheduleInput(saved.schedule));
      toast('Schedule saved');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };

  const newerVersions = async (): Promise<void> => {
    try {
      const { study: saved, changed } = await api(`/studies/${study.id}/task-versions`, {
        method: 'POST',
        schema: TaskVersionsResponse,
      });
      setStudy(saved);
      toast(
        changed.length === 0
          ? 'Every task already has its newest version'
          : `${String(changed.length)} ${changed.length === 1 ? 'task uses its' : 'tasks use their'} newest version now`,
      );
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setQuestion(null);
    }
  };

  return (
    <form
      className="editor-layout"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Section
        icon="layers"
        title="Schedule"
        hint={`${String(draft.length)} ${draft.length === 1 ? 'session' : 'sessions'}, the same for every condition`}
      >
        <fieldset disabled={!canEdit || saving} className="section-body">
          <ScheduleEditor
            value={draft}
            saved={study.schedule}
            opened={study.openedAt !== null}
            language={study.language}
            taskSets={taskSets.data?.taskSets ?? []}
            tasks={tasks.data?.tasks ?? []}
            onChange={(next) => {
              setDraft(next);
              setProblem(null);
            }}
            onNewerVersions={() => {
              setQuestion('newer-versions');
            }}
          />
        </fieldset>
      </Section>

      {problem && <Alert tone="error">{problem}</Alert>}
      {canEdit && (
        <SaveBar
          dirty={dirty}
          saving={saving}
          onUndo={() => {
            setQuestion('discard');
          }}
        />
      )}

      <ConfirmDialog
        open={question === 'newer-versions'}
        title="Use the newer task versions?"
        icon="refresh"
        confirmLabel="Use newer versions"
        onConfirm={() => void newerVersions()}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          Sessions that start from now on get the newest version of each task. Sessions that already
          ran keep the version they had, and the export lists both. This is recorded in the study’s
          log.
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
          setDraft(scheduleInput(study.schedule));
          setProblem(null);
          setQuestion(null);
        }}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>Everything you changed since the last save goes back to how it was.</p>
      </ConfirmDialog>
    </form>
  );
}
