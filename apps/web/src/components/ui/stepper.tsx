'use client';

import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { Icon } from './icons';

/** The steps of taking part: study code, consent, tasks, done. */
export const JOIN_STEP_COUNT = 4;

/** The steps a participant goes through, on the join, consent, progress and thank-you pages. */
export function JoinStepper({ current }: { current: number }): ReactNode {
  return <Stepper steps={useT().steps} current={current} />;
}

/** Numbered steps joined by a line; `current` is an index, or steps.length when all are done. */
export function Stepper({
  steps,
  current,
  label,
}: {
  steps: readonly string[];
  current: number;
  label?: string;
}): ReactNode {
  const t = useT();
  return (
    <ol className="stepper" aria-label={label ?? t.common.progress}>
      {steps.map((step, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={step} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="dot" aria-hidden="true">
              {state === 'done' ? <Icon name="check" size={16} /> : i + 1}
            </span>
            <span>
              {step}
              {state === 'done' && <span className="visually-hidden">{t.common.stepDone}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
