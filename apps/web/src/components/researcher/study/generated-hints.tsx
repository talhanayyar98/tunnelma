'use client';

import type {
  HintFallback,
  LlmProviderId,
  LlmProviderInfo,
  LlmSettings,
  PromptVersion,
} from '@tunnelma/shared';
import {
  ConditionListResponse,
  DEFAULT_LLM_SETTINGS,
  generatedHintsConsent,
  generatedHintsDisclosure,
  LlmPromptsResponse,
  LlmProvidersResponse,
  LlmUsageResponse,
  PROMPT_VERSIONS,
  StudyResponse,
} from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../../lib/api';
import { FALLBACK_LABELS, PROVIDER_LABELS } from '../../../lib/llm';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { CopyButton } from '../../ui/copy-button';
import { Icon } from '../../ui/icons';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { NumberField, SaveBar, Section, Switch } from './form-parts';
import { useStudy } from './study-frame';
import { TryHint } from './try-hint';

/**
 * The language model that writes hints in `llm` conditions: its settings, fixed once the study
 * opens except for the pause; the prompt; trying a hint; and the tokens used.
 */
export function GeneratedHints(): ReactNode {
  const { study, setStudy } = useStudy();
  const canEdit = useCanEdit();
  const toast = useToast();
  const providers = useApi('/llm/providers', LlmProvidersResponse);
  const prompts = useApi('/llm/prompts', LlmPromptsResponse);
  const conditions = useApi(`/studies/${study.id}/conditions`, ConditionListResponse);
  const [draft, setDraft] = useState<LlmSettings | null>(study.llm);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [trials, setTrials] = useState(0);

  const opened = study.openedAt !== null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(study.llm);
  const configured = providers.data?.providers ?? [];
  const used = conditions.data?.conditions.some((c) => c.support.type === 'llm') ?? false;
  const prompt = prompts.data?.prompts.find((p) => p.version === study.llm?.promptVersion);
  const consent = study.consentVersions.at(-1)?.text ?? '';

  const save = async (llm: LlmSettings | null, message: string): Promise<void> => {
    setSaving(true);
    try {
      const { study: saved } = await api(`/studies/${study.id}`, {
        method: 'PATCH',
        body: { llm },
        schema: StudyResponse,
      });
      setStudy(saved);
      setDraft(saved.llm);
      setProblem(null);
      toast(message);
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
    }
  };
  const set = (value: Partial<LlmSettings>): void => {
    if (draft) setDraft({ ...draft, ...value });
    setProblem(null);
  };
  const choose = (): void => {
    const first = configured[0];
    // Hints are written in the language participants see, unless the researcher changes it.
    setDraft({
      ...DEFAULT_LLM_SETTINGS,
      language: study.language,
      ...(first && { provider: first.id, model: first.defaultModel }),
    });
  };

  return (
    <>
      <Section
        icon="cpu"
        title="Generated hints"
        hint="The language model that writes hints in conditions with generated hints"
      >
        <form
          className="section-body"
          onSubmit={(event) => {
            event.preventDefault();
            if (dirty) void save(draft, 'Generated-hint settings saved');
          }}
        >
          {!used && (
            <p className="field-hint">
              No condition gives generated hints. Choose “Generated hints” as the support of a
              condition on the Conditions tab.
            </p>
          )}
          {providers.error !== undefined && (
            <Alert tone="error">{errorMessage(providers.error)}</Alert>
          )}
          {providers.data && configured.length === 0 && (
            <Alert tone="warning">
              No language model is set up on this server. Whoever runs it sets GEMINI_API_KEY, or
              OPENAI_COMPAT_BASE_URL and OPENAI_COMPAT_MODEL, in the API’s environment.
            </Alert>
          )}
          {draft === null ? (
            canEdit &&
            !opened && (
              <div className="actions">
                <button type="button" disabled={configured.length === 0} onClick={choose}>
                  Choose a model
                </button>
              </div>
            )
          ) : (
            <Settings
              draft={draft}
              configured={configured}
              locked={!canEdit || saving || opened}
              onChange={set}
            />
          )}
          {canEdit && !opened && draft !== null && (
            <div className="actions">
              <button
                type="button"
                className="ghost small"
                onClick={() => {
                  setDraft(null);
                }}
              >
                <Icon name="trash" size={16} /> Use no model
              </button>
            </div>
          )}
          {draft?.provider === 'fake' && (
            <Alert tone="warning">
              The fake model gives fixed replies. Use it for tests and demos, never in a real study.
            </Alert>
          )}
          {opened && study.llm && (
            <>
              <p className="field-hint">
                The settings are fixed now that the study is open, so every participant gets hints
                from the same model and prompt.
              </p>
              {canEdit && (
                <Switch
                  label="Pause generated hints (scripted hints are given meanwhile)"
                  on={study.llm.paused}
                  onToggle={(paused) => {
                    if (study.llm && !saving) {
                      void save(
                        { ...study.llm, paused },
                        paused ? 'Generated hints paused' : 'Generated hints resumed',
                      );
                    }
                  }}
                />
              )}
            </>
          )}
          {study.llm &&
            !consent.includes(generatedHintsDisclosure(study.llm.provider, study.language)) && (
              <Alert tone="info">
                <p>
                  The consent text does not say yet that code is sent to the model’s provider. You
                  can add this to it:
                </p>
                <pre className="prompt-text">
                  {generatedHintsConsent(study.llm.provider, study.language)}
                </pre>
                <CopyButton
                  text={generatedHintsConsent(study.llm.provider, study.language)}
                  label="Copy"
                />
              </Alert>
            )}
          {prompt && (
            <details className="prompt-details">
              <summary>The prompt ({prompt.version})</summary>
              <p className="field-hint">
                Sent with every request. The request adds the task, the code, the latest error or
                failed tests, why the hint is asked for, and earlier hints on the task.
              </p>
              <h3>One student</h3>
              <pre className="prompt-text">{prompt.system.solo}</pre>
              <h3>A group</h3>
              <pre className="prompt-text">{prompt.system.group}</pre>
              <p className="field-hint">
                When no other hint is left: “{prompt.generic[study.llm?.language ?? 'en']}”
              </p>
            </details>
          )}
          {problem && <Alert tone="error">{problem}</Alert>}
          {canEdit && !opened && (draft !== null || study.llm !== null) && (
            <SaveBar
              dirty={dirty}
              saving={saving}
              onUndo={() => {
                setDraft(study.llm);
                setProblem(null);
              }}
            />
          )}
        </form>
      </Section>
      {study.llm && canEdit && (
        <TryHint
          dirty={dirty}
          onTried={() => {
            setTrials((n) => n + 1);
          }}
        />
      )}
      {study.llm && <Usage key={trials} studyId={study.id} />}
    </>
  );
}

function Settings({
  draft,
  configured,
  locked,
  onChange,
}: {
  draft: LlmSettings;
  configured: LlmProviderInfo[];
  locked: boolean;
  onChange: (value: Partial<LlmSettings>) => void;
}): ReactNode {
  const ids = configured.map((p) => p.id);
  const providers = ids.includes(draft.provider) ? ids : [draft.provider, ...ids];
  return (
    <fieldset disabled={locked} className="section-body">
      <div className="row">
        <label>
          Provider
          <select
            value={draft.provider}
            onChange={(e) => {
              const provider = e.target.value as LlmProviderId;
              const model = configured.find((p) => p.id === provider)?.defaultModel;
              onChange({ provider, ...(model && { model }) });
            }}
          >
            {providers.map((id) => (
              <option key={id} value={id}>
                {PROVIDER_LABELS[id]}
                {ids.includes(id) ? '' : ' (not set up on this server)'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Model
          <input
            required
            maxLength={100}
            value={draft.model}
            onChange={(e) => {
              onChange({ model: e.target.value });
            }}
          />
        </label>
        <label>
          Prompt version
          <select
            value={draft.promptVersion}
            onChange={(e) => {
              onChange({ promptVersion: e.target.value as PromptVersion });
            }}
          >
            {PROMPT_VERSIONS.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Language of hints
          <select
            value={draft.language}
            onChange={(e) => {
              onChange({ language: e.target.value as LlmSettings['language'] });
            }}
          >
            <option value="en">English</option>
            <option value="fi">Finnish</option>
          </select>
        </label>
      </div>
      <div className="row">
        <label>
          Temperature
          <input
            type="number"
            min={0}
            max={1}
            step={0.1}
            value={draft.temperature}
            onChange={(e) => {
              onChange({ temperature: Number(e.target.value) });
            }}
          />
        </label>
        <NumberField
          label="Time limit (s)"
          min={2}
          max={60}
          value={draft.timeoutSec}
          onChange={(timeoutSec) => {
            onChange({ timeoutSec });
          }}
        />
        <label>
          Token budget
          <input
            type="number"
            min={1000}
            step={1000}
            placeholder="no limit"
            value={draft.tokenBudget ?? ''}
            onChange={(e) => {
              onChange({ tokenBudget: e.target.value === '' ? null : Number(e.target.value) });
            }}
          />
        </label>
      </div>
      <p className="field-hint">
        The model is pinned: write its exact id. The time limit covers the retry too; after it, the
        task’s next scripted hint is given. Once the budget (tokens in and out, trials included) is
        used, all hints are scripted.
      </p>
    </fieldset>
  );
}

/** Requests, fallbacks and tokens per day. Tokens, not money: prices change and differ. */
function Usage({ studyId }: { studyId: string }): ReactNode {
  const { data, error } = useApi(`/studies/${studyId}/llm/usage`, LlmUsageResponse);
  const number = (n: number) => n.toLocaleString('en-GB');
  return (
    <Section icon="gauge" title="Model usage" hint="Per day (UTC), trials included">
      <div className="section-body">
        {error !== undefined && <Alert tone="error">{errorMessage(error)}</Alert>}
        {data && (
          <>
            <p data-testid="llm-budget">
              <strong>{number(data.used)}</strong> tokens used
              {data.budget !== null &&
                ` of ${number(data.budget)} (${number(Math.max(0, data.budget - data.used))} left)`}
              .
            </p>
            {data.days.length === 0 ? (
              <p className="muted">No requests yet.</p>
            ) : (
              <div className="table-scroll">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Hints</th>
                      <th>Requests</th>
                      <th>Failed</th>
                      <th>Fell back</th>
                      <th>Trials</th>
                      <th>Tokens in</th>
                      <th>Tokens out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.days.map((d) => (
                      <tr key={d.day}>
                        <td>{d.day}</td>
                        <td>{d.hints}</td>
                        <td>{d.calls}</td>
                        <td>{d.failedCalls}</td>
                        <td>
                          {Object.entries(d.fallbacks)
                            .map(
                              ([why, n]) => `${String(n)} ${FALLBACK_LABELS[why as HintFallback]}`,
                            )
                            .join(', ') || '0'}
                        </td>
                        <td>{d.trials}</td>
                        <td>{number(d.inputTokens)}</td>
                        <td>{number(d.outputTokens)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
