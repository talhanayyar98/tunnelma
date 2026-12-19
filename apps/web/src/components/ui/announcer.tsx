'use client';

import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/** Messages within this time of each other are read out together rather than replacing each other. */
const TOGETHER_MS = 1_000;

/**
 * Text for screen readers to read out politely, after what they are reading: run results, a hint
 * or a check-in that appeared somewhere else on the page. The live region is always in the page,
 * so a change to its text is announced; the same text twice in a row is announced twice.
 */
export function useAnnouncer(): { announce: (text: string) => void; region: ReactNode } {
  const [message, setMessage] = useState({ text: '', count: 0 });
  const last = useRef(0);
  const announce = useCallback((text: string) => {
    const now = Date.now();
    const together = now - last.current < TOGETHER_MS;
    last.current = now;
    setMessage((current) => ({
      text: together && current.text ? `${current.text} ${text}` : text,
      count: current.count + 1,
    }));
  }, []);
  // A no-break space on every other message makes a repeated text a change.
  const region = (
    <div
      className="visually-hidden"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="announcer"
    >
      {message.text}
      {message.count % 2 === 1 ? ' ' : ''}
    </div>
  );
  return { announce, region };
}
