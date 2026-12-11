'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { Icon } from './icons';

/** Copies a text and says so for a moment. The clipboard needs https or localhost. */
export function CopyButton({
  text,
  label = 'Copy',
  description,
}: {
  text: string;
  label?: string;
  /** The button's accessible name when `label` alone is unclear, such as "Copy the join link". */
  description?: string;
}): ReactNode {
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
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : label}
      </span>
    </button>
  );
}
