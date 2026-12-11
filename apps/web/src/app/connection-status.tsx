'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { CONNECTION_TEXT, connectionState } from '../lib/health';
import type { ConnectionState } from '../lib/health';

/** Asks the API (through this server's /api proxy) whether it and the database are running. */
export function ConnectionStatus(): ReactNode {
  const [state, setState] = useState<ConnectionState>({ kind: 'checking' });

  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      let response: { ok: boolean; body: unknown } | null = null;
      try {
        const res = await fetch('/api/health', { cache: 'no-store', signal: abort.signal });
        response = { ok: res.ok, body: await res.json().catch(() => null) };
      } catch {
        if (abort.signal.aborted) return;
      }
      setState(connectionState(response));
    })();
    return () => {
      abort.abort();
    };
  }, []);

  return (
    <p className="status" data-state={state.kind} role="status" data-testid="connection-status">
      {CONNECTION_TEXT[state.kind]}
    </p>
  );
}
