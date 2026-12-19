'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { LanguageProvider, useDocumentTitle, useT } from '../../i18n/context';
import { browserLanguage, dateTime } from '../../i18n/language';
import type { Finished } from '../../lib/study/finished';
import { loadFinished } from '../../lib/study/finished';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icons';
import { PublicPage } from '../ui/site-header';
import { JOIN_STEP_COUNT, JoinStepper } from '../ui/stepper';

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
export default function DonePage({ study }: { study: string }): ReactNode {
  const [finished] = useState<Finished | null>(() => loadFinished(study));
  return (
    <LanguageProvider language={finished?.language ?? browserLanguage()}>
      <PublicPage size="narrow">
        <JoinStepper current={JOIN_STEP_COUNT} />
        <DoneCard finished={finished} />
      </PublicPage>
    </LanguageProvider>
  );
}

function DoneCard({ finished }: { finished: Finished | null }): ReactNode {
  const t = useT();
  useDocumentTitle('done');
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
      <h1>{t.done.thanks}</h1>
      <p className="lead">
        {finished && finished.sessions > 1
          ? t.done.sessionDone(finished.done, finished.sessions)
          : t.done.finished}
      </p>
      {more && (
        <div className="code-ticket">
          <span className="muted small">{t.done.next(more.title)}</span>
          <strong>
            {more.opensAt ? t.progress.opens(dateTime(more.opensAt, t)) : t.done.openNow}
          </strong>
          {finished?.personalCode && (
            <>
              <p className="muted small">{t.done.comeBack}</p>
              <code className="personal-code" data-testid="personal-code">
                {finished.personalCode}
              </code>
              <CopyButton text={finished.personalCode} description={t.progress.copyPersonal} />
            </>
          )}
          {!more.opensAt && (
            <Link className="button primary" href="/join?with=personal">
              {t.done.continueNow} <Icon name="arrow-right" />
            </Link>
          )}
        </div>
      )}
      {finished && !more && finished.done >= finished.sessions && finished.sessions > 1 && (
        <p>{t.done.everySession}</p>
      )}
      {finished && (
        <div className="code-ticket">
          <span className="muted small">{t.done.tookPartAs}</span>
          <strong data-testid="participant-code">{finished.participantCode}</strong>
          <CopyButton text={finished.participantCode} description={t.done.copyParticipant} />
          <p className="muted small">{t.done.askLater}</p>
        </div>
      )}
      <p className="muted">{t.done.closeTab}</p>
    </div>
  );
}
