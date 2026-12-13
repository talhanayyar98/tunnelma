'use client';

import type { ScriptKind } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import type { OpenPrompt } from '../../lib/study/work';
import { Icon } from '../ui/icons';

const TITLE: Record<ScriptKind, string> = {
  role_swap: 'Roles',
  explain_before_run: 'Before you run',
  turn_taking: 'Take turns',
};

/**
 * A collaboration prompt in the task brief, shown to the whole group, with why it appeared. For
 * the member whose run waits on it, "Run now" starts the run; closing it drops the run.
 */
export function PromptCard({
  prompt,
  waiting,
  onRunNow,
  onAcknowledge,
  onDismiss,
}: {
  prompt: OpenPrompt;
  /** This member's run waits for this prompt. */
  waiting: boolean;
  onRunNow: () => void;
  onAcknowledge: () => void;
  onDismiss: () => void;
}): ReactNode {
  return (
    <aside
      className="prompt-card"
      aria-label={`Prompt: ${TITLE[prompt.script]}`}
      data-script={prompt.script}
      data-testid="prompt"
    >
      <header>
        <Icon name="users" size={16} />
        <strong>{TITLE[prompt.script]}</strong>
        <button
          type="button"
          className="ghost icon-only"
          aria-label={waiting ? 'Close the prompt without running' : 'Close the prompt'}
          onClick={onDismiss}
        >
          <Icon name="x" size={16} />
        </button>
      </header>
      <p className="prompt-text">{prompt.text}</p>
      <p className="hint-why">
        <Icon name="info" size={14} /> Why am I seeing this? {prompt.why}.
      </p>
      <div className="prompt-actions">
        {waiting ? (
          <button type="button" className="primary small" onClick={onRunNow}>
            <Icon name="play" size={14} /> Run now
          </button>
        ) : (
          <button type="button" className="small" onClick={onAcknowledge}>
            OK
          </button>
        )}
      </div>
    </aside>
  );
}
