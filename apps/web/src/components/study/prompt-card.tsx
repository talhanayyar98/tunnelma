'use client';

import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import type { OpenPrompt } from '../../lib/study/work';
import { Icon } from '../ui/icons';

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
  const t = useT();
  const title = t.prompt.title[prompt.script];
  return (
    <aside
      className="prompt-card"
      aria-label={t.prompt.label(title)}
      data-script={prompt.script}
      data-testid="prompt"
    >
      <header>
        <Icon name="users" size={16} />
        <strong>{title}</strong>
        <button
          type="button"
          className="ghost icon-only"
          aria-label={waiting ? t.prompt.closeWithoutRunning : t.prompt.close}
          onClick={onDismiss}
        >
          <Icon name="x" size={16} />
        </button>
      </header>
      <p className="prompt-text">{prompt.text}</p>
      <p className="hint-why">
        <Icon name="info" size={14} /> {t.hint.why} {prompt.why}.
      </p>
      <div className="prompt-actions">
        {waiting ? (
          <button type="button" className="primary small" onClick={onRunNow}>
            <Icon name="play" size={14} /> {t.workspace.runNow}
          </button>
        ) : (
          <button type="button" className="small" onClick={onAcknowledge}>
            {t.common.ok}
          </button>
        )}
      </div>
    </aside>
  );
}
