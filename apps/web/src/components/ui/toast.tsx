'use client';

import { createContext, use, useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Icon } from './icons';

type Tone = 'success' | 'error' | 'info';
type ShowToast = (text: string, tone?: Tone) => void;

interface Toast {
  id: number;
  text: string;
  tone: Tone;
}

const ICON = { success: 'check-circle', error: 'alert', info: 'info' } as const;
const SHOWN_MS = 4_000;

const ToastContext = createContext<ShowToast | null>(null);

/** Short messages in the corner that go away on their own, such as "Study saved". */
export function ToastProvider({ children }: { children: ReactNode }): ReactNode {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);

  const show = useCallback<ShowToast>((text, tone = 'success') => {
    next.current += 1;
    const id = next.current;
    // At most three at a time; the oldest goes first.
    setToasts((all) => [...all.slice(-2), { id, text, tone }]);
    setTimeout(() => {
      setToasts((all) => all.filter((t) => t.id !== id));
    }, SHOWN_MS);
  }, []);

  return (
    <ToastContext value={show}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast" data-tone={t.tone}>
            <Icon name={ICON[t.tone]} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastContext>
  );
}

export function useToast(): ShowToast {
  const show = use(ToastContext);
  if (!show) throw new Error('useToast() needs a <ToastProvider> around it.');
  return show;
}
