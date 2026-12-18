'use client';

import type { HintAudience, LlmTryRequest, SupportRuleKind, TryProblem } from '@tunnelma/shared';
import { LlmTryResponse, TaskDetailResponse, TaskListResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, problemText } from '../../../lib/api';
import { FALLBACK_LABELS } from '../../../lib/llm';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { Icon } from '../../ui/icons';
import { Spinner } from '../../ui/spinner';
import { Section } from './form-parts';
import { useStudy } from './study-frame';

type LatestKind = 'none' | TryProblem['kind'];

const RULES: { value: SupportRuleKind; label: string }[] = [
  { value: 'failed_runs', label: 'Failed runs' },
  { value: 'idle_after_error', label: 'No editing after a failed run' },
  { value: 'checkin_answer', label: 'A check-in answer' },
  { value: 'estimated_state', label: 'The state estimate' },
];

/**
 * One hint from sample input, with the study's saved settings: the request exactly as sent, the
 * raw replies, the check's verdict and the hint. Trials are audited and counted in the usage.
 */
export function TryHint({ dirty, onTried }: { dirty: boolean; onTried: () => void }): ReactNode {
  const { study } = useStudy();
  const tasks = useApi('/tasks', TaskListResponse);
  const [taskId, setTaskId] = useState('');
  const [code, setCode] = useState('');
  const [audience, setAudience] = useState<HintAudience>('solo');
  const [rule, setRule] = useState<SupportRuleKind>('failed_runs');
  const [latest, setLatest] = useState<LatestKind>('error');
  const [name, setName] = useState('NameError');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<LlmTryResponse | null>(null);

  const active = tasks.data?.tasks.filter((t) => t.status === 'active') ?? [];

  const pickTask = async (id: string): Promise<void> => {
    setTaskId(id);
    if (!id) return;
    try {
      const { task } = await api(`/tasks/${id}`, { schema: TaskDetailResponse });
      setCode(task.starterCode);
    } catch (e) {
      setProblem(problemText(e));
    }
  };

  const problemOf = (): TryProblem | null => {
    switch (latest) {
      case 'none':
        return null;
      case 'timeout':
        return { kind: 'timeout' };
      case 'error':
        return { kind: 'error', errorType: name, message };
      case 'tests':
        return { kind: 'tests', failed: [{ name, message }] };
    }
  };

  const run = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const body: LlmTryRequest = { taskId, code, latest: problemOf(), audience, rule };
      setResult(
        await api(`/studies/${study.id}/llm/try`, {
          method: 'POST',
          body,
          schema: LlmTryResponse,
        }),
      );
      onTried();
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      icon="sparkles"
      title="Try a hint"
      hint="See what the model writes for sample code, before participants do"
    >
      <form
        className="section-body"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <div className="row">
          <label>
            Task
            <select
              required
              value={taskId}
              onChange={(e) => {
                void pickTask(e.target.value);
              }}
            >
              <option value="">Choose a task…</option>
              {active.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            For
            <select
              value={audience}
              onChange={(e) => {
                setAudience(e.target.value as HintAudience);
              }}
            >
              <option value="solo">One student</option>
              <option value="group">A group</option>
            </select>
          </label>
          <label>
            After
            <select
              value={rule}
              onChange={(e) => {
                setRule(e.target.value as SupportRuleKind);
              }}
            >
              {RULES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          The student’s code
          <textarea
            className="code-input"
            rows={10}
            spellCheck={false}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
          />
        </label>
        <div className="row">
          <label>
            The latest run
            <select
              value={latest}
              onChange={(e) => {
                setLatest(e.target.value as LatestKind);
              }}
            >
              <option value="error">An error</option>
              <option value="tests">A failed test</option>
              <option value="timeout">Ran out of time</option>
              <option value="none">Nothing went wrong</option>
            </select>
          </label>
          {(latest === 'error' || latest === 'tests') && (
            <>
              <label>
                {latest === 'error' ? 'Error type' : 'Test name'}
                <input
                  required
                  maxLength={latest === 'error' ? 100 : 200}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                  }}
                />
              </label>
              <label>
                Message
                <input
                  maxLength={500}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                  }}
                />
              </label>
            </>
          )}
        </div>
        {dirty && <p className="field-hint">Save the settings first: trials use the saved ones.</p>}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy || dirty || !taskId}>
            {busy ? <Spinner /> : <Icon name="play" size={16} />} Try a hint
          </button>
        </div>
        {problem && <Alert tone="error">{problem}</Alert>}
      </form>
      {result && <TryResult result={result} />}
    </Section>
  );
}

function TryResult({ result }: { result: LlmTryResponse }): ReactNode {
  return (
    <div className="section-body try-result" data-testid="try-result">
      {result.hint !== null ? (
        <div className="hint-preview">
          <p className="subsection-title">The hint a participant would see</p>
          <p>{result.hint}</p>
        </div>
      ) : (
        <Alert tone="warning">
          No usable hint ({result.fallback ? FALLBACK_LABELS[result.fallback] : 'no reply'}): a
          participant would get the task’s next scripted hint.
        </Alert>
      )}
      <p className="field-hint">
        {result.provider} · {result.model} · prompt {result.promptVersion}
      </p>
      {result.calls.map((call) => (
        <details key={call.attempt} className="prompt-details">
          <summary>
            Request {call.attempt}:{' '}
            {call.error ? `failed (${call.error})` : `check ${call.check ?? 'not run'}`} ·{' '}
            {Math.round(call.latencyMs)} ms
            {call.inputTokens !== undefined &&
              ` · ${String(call.inputTokens)} tokens in, ${String(call.outputTokens ?? 0)} out`}
          </summary>
          <h3>Request as sent</h3>
          <pre className="prompt-text">{call.prompt}</pre>
          {call.reply !== undefined && (
            <>
              <h3>Reply</h3>
              <pre className="prompt-text">{call.reply}</pre>
            </>
          )}
        </details>
      ))}
      <details className="prompt-details">
        <summary>System prompt</summary>
        <pre className="prompt-text">{result.system}</pre>
      </details>
    </div>
  );
}
