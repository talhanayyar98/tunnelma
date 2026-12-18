'use client';

import type { MlModelInfo } from '@tunnelma/shared';
import {
  ConditionListResponse,
  MlModelsResponse,
  modelAllowed,
  modelMode,
  StudyResponse,
} from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../../lib/api';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { SaveBar, Section } from './form-parts';
import { useStudy } from './study-frame';

/** How a model is named in the list: its id, and whether it learned from made-up data. */
function modelLabel(model: MlModelInfo): string {
  return `${model.id}${model.synthetic ? ' (synthetic data)' : ''}`;
}

/**
 * The model that estimates participants' states once a minute, fixed once the study opens.
 * Estimates are logged and shown on the session timeline; they give hints only through the
 * estimate rule of a condition.
 */
export function StateEstimation(): ReactNode {
  const { study, setStudy } = useStudy();
  const canEdit = useCanEdit();
  const toast = useToast();
  const models = useApi('/ml/models', MlModelsResponse);
  const conditions = useApi(`/studies/${study.id}/conditions`, ConditionListResponse);
  const [draft, setDraft] = useState(study.estimation?.model ?? '');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const opened = study.openedAt !== null;
  const current = study.estimation?.model ?? '';
  const dirty = draft !== current;
  const offered = (models.data?.models ?? []).filter((m) => modelAllowed(m.id, study.mode));
  const ids = offered.map((m) => m.id);
  const choices = draft === '' || ids.includes(draft) ? ids : [draft, ...ids];
  const chosen = models.data?.models.find((m) => m.id === draft);
  const labModel = draft !== '' && modelMode(draft) === 'lab';
  const bothSignals = study.signals.face && study.signals.mouse;
  const ruleUsed =
    conditions.data?.conditions.some((c) =>
      c.support.rules.some((r) => r.kind === 'estimated_state'),
    ) ?? false;

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      const { study: saved } = await api(`/studies/${study.id}`, {
        method: 'PATCH',
        body: { estimation: draft === '' ? null : { model: draft } },
        schema: StudyResponse,
      });
      setStudy(saved);
      setDraft(saved.estimation?.model ?? '');
      setProblem(null);
      toast(saved.estimation ? 'State estimation saved' : 'State estimation turned off');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section
      icon="activity"
      title="State estimation"
      hint="A model that estimates once a minute whether a participant is struggling"
    >
      <form
        className="section-body"
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty) void save();
        }}
      >
        <p className="field-hint">
          Each estimate is logged with the features the model was given and shown on the session
          timeline. Participants never see estimates; they lead to hints only in conditions with the
          estimate rule{ruleUsed ? ' (this study has one)' : ''}.
        </p>
        {models.error !== undefined && <Alert tone="error">{errorMessage(models.error)}</Alert>}
        {models.data && !models.data.available && (
          <Alert tone="warning">
            The ML service does not answer, so estimates would be “unknown”. Whoever runs Tunnelma
            starts it with <code>pnpm ml:dev</code>, or as the <code>ml</code> service in Docker
            Compose.
          </Alert>
        )}
        <fieldset disabled={!canEdit || saving || opened} className="section-body">
          <label>
            Model
            <select
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setProblem(null);
              }}
            >
              <option value="">Off: no estimates</option>
              {choices.map((id) => {
                const model = offered.find((m) => m.id === id);
                return (
                  <option key={id} value={id}>
                    {model ? modelLabel(model) : `${id} (not available)`}
                  </option>
                );
              })}
            </select>
          </label>
          {study.mode === 'course' && (
            <p className="field-hint">
              Course studies can use only course models, which read task-level events: runs, test
              results, pauses in whole minutes, hints and check-in answers. Never typing timing, the
              mouse or the camera.
            </p>
          )}
        </fieldset>
        {labModel && bothSignals && (
          <p className="field-hint">
            Lab models also read the last minute of webcam and mouse features. Participants who
            decline either, or whose camera does not start, get “unknown” estimates.
          </p>
        )}
        {labModel && !bothSignals && (
          <Alert tone="warning">
            {draft} reads webcam and mouse features, but this study does not record both (see Lab
            signals), so every estimate would be “unknown”. Turn on both, or choose a course model.
          </Alert>
        )}
        {opened && (
          <p className="field-hint">
            The model is fixed now that the study is open, so every estimate comes from the same
            one.
          </p>
        )}
        {chosen?.synthetic && (
          <Alert tone="warning">
            {chosen.id} was trained on synthetic data. It shows that estimation works from end to
            end; it says nothing about real students. Retrain it on a pilot’s data before relying on
            it.
          </Alert>
        )}
        {chosen && (
          <details className="prompt-details" data-testid="model-card">
            <summary>
              Model card: {chosen.id}, version {chosen.version}, trained{' '}
              {chosen.trainedAt.slice(0, 10)} on {chosen.features.length} features
            </summary>
            <pre className="prompt-text">{chosen.card}</pre>
          </details>
        )}
        {problem && <Alert tone="error">{problem}</Alert>}
        {canEdit && !opened && (draft !== '' || current !== '') && (
          <SaveBar
            dirty={dirty}
            saving={saving}
            onUndo={() => {
              setDraft(current);
              setProblem(null);
            }}
          />
        )}
      </form>
    </Section>
  );
}
