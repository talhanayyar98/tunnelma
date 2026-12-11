'use client';

import type { Researcher } from '@tunnelma/shared';
import { MeResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, use, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';

const ResearcherContext = createContext<Researcher | null>(null);

/** The signed-in researcher. Only inside the researcher pages. */
export function useResearcher(): Researcher {
  const researcher = use(ResearcherContext);
  if (!researcher)
    throw new Error('useResearcher() is only available inside the researcher pages.');
  return researcher;
}

/** Viewers can look at everything but change nothing. */
export function useCanEdit(): boolean {
  return useResearcher().role !== 'viewer';
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; researcher: Researcher };

/** Checks the login, then shows the researcher pages with a header. */
export function ResearcherShell({ children }: { children: ReactNode }): ReactNode {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    const abort = new AbortController();
    api('/auth/me', { schema: MeResponse, signal: abort.signal }).then(
      ({ researcher }) => {
        setState({ kind: 'ready', researcher });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        if (error instanceof ApiRequestError && error.status === 401) {
          router.replace(`/researcher/login?next=${encodeURIComponent(pathname)}`);
          return;
        }
        setState({ kind: 'error', message: errorMessage(error) });
      },
    );
    return () => {
      abort.abort();
    };
  }, [router, pathname]);

  if (state.kind === 'loading') {
    return (
      <main className="wide">
        <p role="status">Loading…</p>
      </main>
    );
  }
  if (state.kind === 'error') {
    return (
      <main className="wide">
        <p role="alert">{state.message}</p>
      </main>
    );
  }

  const logout = async (): Promise<void> => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/researcher/login');
  };

  return (
    <ResearcherContext value={state.researcher}>
      <header className="researcher-bar">
        <Link href="/researcher" className="brand">
          Tunnelma · Research
        </Link>
        <span className="muted">
          {state.researcher.name} ({state.researcher.role})
        </span>
        <button
          type="button"
          onClick={() => {
            void logout();
          }}
        >
          Log out
        </button>
      </header>
      <main className="wide">{children}</main>
    </ResearcherContext>
  );
}
