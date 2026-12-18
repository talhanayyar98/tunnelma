'use client';

import type { ReactNode } from 'react';

import type { OpenHint } from '../../lib/study/work';
import { Markdown } from '../markdown';
import { Icon } from '../ui/icons';

/**
 * A hint in the task brief, with why it appeared. It stays until the student closes it or moves
 * to another task; rating it is optional.
 */
export function HintCard({
  hint,
  onRate,
  onDismiss,
}: {
  hint: OpenHint;
  onRate: (rating: 'helpful' | 'not_helpful') => void;
  onDismiss: () => void;
}): ReactNode {
  return (
    <aside className="hint-card" aria-label="Hint" data-testid="hint">
      <header>
        <Icon name="sparkles" size={16} />
        <strong>Hint</strong>
        <button
          type="button"
          className="ghost icon-only"
          aria-label="Close the hint"
          onClick={onDismiss}
        >
          <Icon name="x" size={16} />
        </button>
      </header>
      <div className="hint-text">
        <Markdown>{hint.text}</Markdown>
      </div>
      <p className="hint-why">
        <Icon name="info" size={14} /> Why am I seeing this? {hint.why}.
      </p>
      {hint.kind === 'llm' && (
        <p className="hint-source" data-testid="hint-source">
          <Icon name="cpu" size={14} /> Written by AI
        </p>
      )}
      <div className="hint-rating" role="group" aria-label="Was this hint helpful?">
        <span>Was this helpful?</span>
        <button
          type="button"
          className="small"
          aria-pressed={hint.rating === 'helpful'}
          onClick={() => {
            onRate('helpful');
          }}
        >
          Helpful
        </button>
        <button
          type="button"
          className="small"
          aria-pressed={hint.rating === 'not_helpful'}
          onClick={() => {
            onRate('not_helpful');
          }}
        >
          Not helpful
        </button>
      </div>
    </aside>
  );
}
