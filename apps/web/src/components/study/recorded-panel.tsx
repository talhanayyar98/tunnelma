'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { Disclosure } from '../disclosure';

/** The "What's being recorded" link and the panel it opens. */
export function RecordedPanel({ participantCode }: { participantCode: string }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="link-button"
        aria-expanded={open}
        aria-controls="recorded-panel"
        onClick={() => {
          setOpen(!open);
        }}
      >
        What’s being recorded
      </button>
      {open && (
        <section id="recorded-panel" className="recorded-panel" aria-label="What’s being recorded">
          <p>
            You take part as <strong>{participantCode}</strong>. Nothing here is linked to your
            name.
          </p>
          <Disclosure />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
            }}
          >
            Close
          </button>
        </section>
      )}
    </>
  );
}
