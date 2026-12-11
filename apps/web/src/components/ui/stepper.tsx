import type { ReactNode } from 'react';

import { Icon } from './icons';

/** The steps a participant goes through, shown on the join, consent and thank-you pages. */
export const JOIN_STEPS = ['Study code', 'Consent', 'Tasks', 'Done'] as const;

/** Numbered steps joined by a line; `current` is an index, or steps.length when all are done. */
export function Stepper({
  steps,
  current,
  label = 'Progress',
}: {
  steps: readonly string[];
  current: number;
  label?: string;
}): ReactNode {
  return (
    <ol className="stepper" aria-label={label}>
      {steps.map((step, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={step} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="dot" aria-hidden="true">
              {state === 'done' ? <Icon name="check" size={16} /> : i + 1}
            </span>
            <span>
              {step}
              {state === 'done' && <span className="visually-hidden"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
