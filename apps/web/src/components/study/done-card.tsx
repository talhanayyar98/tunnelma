'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { readableDateTime } from '../../lib/dates';
import type { Finished } from '../../lib/study/finished';
import { loadFinished } from '../../lib/study/finished';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icons';

const CONFETTI_COLOURS = ['#4f46e5', '#f59e0b', '#818cf8', '#fbbf24', '#10b981', '#f472b6'];

/** Pieces spread evenly over the card, each with its own colour, delay, drift and spin. */
const CONFETTI = Array.from({ length: 18 }, (_, i) => ({
  '--x': `${String(((i * 37) % 96) + 2)}%`,
  '--c': CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
  '--d': `${String((i % 6) * 90)}ms`,
  '--drift': `${String((((i * 13) % 9) - 4) / 2)}rem`,
  '--r': `${String(((i * 71) % 360) + 180)}deg`,
})) as CSSProperties[];

/**
 * The thank-you card after a session. The browser has forgotten the participant by now; what it
 * shows (the next session, the code to come back with) was kept for this tab only. Rendered only
 * in the browser, which has that record.
 */
export default function DoneCard({ studyId }: { studyId: string }): ReactNode {
  const [finished] = useState<Finished | null>(() => loadFinished(studyId));
  const more = finished?.next ?? null;

  return (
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
      <p className="lead">
        {finished && finished.sessions > 1
          ? `Session ${String(finished.done)} of ${String(finished.sessions)} is finished and your work has been saved.`
          : 'Your session is finished and your work has been saved.'}
      </p>
      {more && (
        <div className="code-ticket">
          <span className="muted small">Next: {more.title}</span>
          <strong>{more.opensAt ? `Opens ${readableDateTime(more.opensAt)}` : 'Open now'}</strong>
          {finished?.personalCode && (
            <>
              <p className="muted small">
                To come back, choose “I have a personal code” on the join page and enter:
              </p>
              <code className="personal-code" data-testid="personal-code">
                {finished.personalCode}
              </code>
              <CopyButton text={finished.personalCode} description="Copy your personal code" />
            </>
          )}
          {!more.opensAt && (
            <Link className="button primary" href="/join?with=personal">
              Continue now <Icon name="arrow-right" />
            </Link>
          )}
        </div>
      )}
      {finished && !more && finished.done >= finished.sessions && finished.sessions > 1 && (
        <p>You have done every session of this study.</p>
      )}
      {finished && (
        <div className="code-ticket">
          <span className="muted small">You took part as</span>
          <strong data-testid="participant-code">{finished.participantCode}</strong>
          <CopyButton text={finished.participantCode} description="Copy your participant code" />
          <p className="muted small">
            If you want to ask about your data later, give the research team this code.
          </p>
        </div>
      )}
      <p className="muted">You can close this tab now.</p>
    </div>
  );
}
