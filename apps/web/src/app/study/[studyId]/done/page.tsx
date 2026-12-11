import { ParticipantCode } from '@tunnelma/shared';
import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';

import { CopyButton } from '../../../../components/ui/copy-button';
import { PublicPage } from '../../../../components/ui/site-header';
import { JOIN_STEPS, Stepper } from '../../../../components/ui/stepper';

export const metadata: Metadata = { title: 'Thank you · Tunnelma' };

const CONFETTI_COLOURS = ['#4f46e5', '#f59e0b', '#818cf8', '#fbbf24', '#10b981', '#f472b6'];

/** Pieces spread evenly over the card, each with its own colour, delay, drift and spin. */
const CONFETTI = Array.from({ length: 18 }, (_, i) => ({
  '--x': `${String(((i * 37) % 96) + 2)}%`,
  '--c': CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
  '--d': `${String((i % 6) * 90)}ms`,
  '--drift': `${String((((i * 13) % 9) - 4) / 2)}rem`,
  '--r': `${String(((i * 71) % 360) + 180)}deg`,
})) as CSSProperties[];

export default async function DonePage({
  searchParams,
}: PageProps<'/study/[studyId]/done'>): Promise<ReactNode> {
  const { code } = await searchParams;
  const parsed = ParticipantCode.safeParse(code);
  return (
    <PublicPage size="narrow">
      <Stepper steps={JOIN_STEPS} current={JOIN_STEPS.length} />
      <div className="card done-card">
        <div className="confetti" aria-hidden="true">
          {CONFETTI.map((style, i) => (
            <i key={i} style={style} />
          ))}
        </div>
        <svg className="done-check" viewBox="0 0 52 52" aria-hidden="true">
          <circle cx="26" cy="26" r="23" />
          <path d="M15 27l7.5 7.5L37.5 19" />
        </svg>
        <h1>Thank you!</h1>
        <p className="lead">Your session is finished and your work has been saved.</p>
        {parsed.success && (
          <div className="code-ticket">
            <span className="muted small">You took part as</span>
            <strong data-testid="participant-code">{parsed.data}</strong>
            <CopyButton text={parsed.data} description="Copy your participant code" />
            <p className="muted small">
              If you want to ask about your data later, give the research team this code.
            </p>
          </div>
        )}
        <p className="muted">You can close this tab now.</p>
      </div>
    </PublicPage>
  );
}
