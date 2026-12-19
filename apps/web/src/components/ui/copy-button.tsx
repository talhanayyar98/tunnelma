'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { Icon } from './icons';

/** Copies a text and says so for a moment. The clipboard needs https or localhost. */
export function CopyButton({
  text,
  label,
  description,
}: {
  text: string;
  label?: string;
  /** The button's accessible name when `label` alone is unclear, such as "Copy the join link". */
  description?: string;
}): ReactNode {
  const t = useT();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => {
      setState('idle');
    }, 1_800);
    return () => {
      clearTimeout(timer);
    };
  }, [state]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  };

  return (
    <button
      type="button"
      className="copy-button small"
      data-copied={state === 'copied'}
      aria-label={description}
      onClick={() => void copy()}
    >
      <Icon name={state === 'copied' ? 'check' : 'copy'} size={16} />
      <span aria-live="polite">
        {state === 'copied'
          ? t.common.copied
          : state === 'failed'
            ? t.common.copyFailed
            : (label ?? t.common.copy)}
      </span>
    </button>
  );
}
