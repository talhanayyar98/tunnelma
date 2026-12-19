'use client';

import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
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
  const t = useT();
  return (
    <aside className="hint-card" aria-label={t.hint.title} data-testid="hint">
      <header>
        <Icon name="sparkles" size={16} />
        <strong>{t.hint.title}</strong>
        <button
          type="button"
          className="ghost icon-only"
          aria-label={t.hint.close}
          onClick={onDismiss}
        >
          <Icon name="x" size={16} />
        </button>
      </header>
      <div className="hint-text">
        <Markdown>{hint.text}</Markdown>
      </div>
      <p className="hint-why">
        <Icon name="info" size={14} /> {t.hint.why} {hint.why}.
      </p>
      {hint.kind === 'llm' && (
        <p className="hint-source" data-testid="hint-source">
          <Icon name="cpu" size={14} /> {t.hint.writtenByAi}
        </p>
      )}
      <div className="hint-rating" role="group" aria-label={t.hint.helpfulGroup}>
        <span>{t.hint.wasHelpful}</span>
        <button
          type="button"
          className="small"
          aria-pressed={hint.rating === 'helpful'}
          onClick={() => {
            onRate('helpful');
          }}
        >
          {t.hint.helpful}
        </button>
        <button
          type="button"
          className="small"
          aria-pressed={hint.rating === 'not_helpful'}
          onClick={() => {
            onRate('not_helpful');
          }}
        >
          {t.hint.notHelpful}
        </button>
      </div>
    </aside>
  );
}
