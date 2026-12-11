'use client';

import { useCallback, useEffect, useState } from 'react';
import type { z } from 'zod';

import { api } from './api';

export interface ApiState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

/** GETs `/api{path}` when the component shows, and again on reload(). */
export function useApi<S extends z.ZodType>(path: string, schema: S): ApiState<z.output<S>> {
  const [state, setState] = useState<{
    data: z.output<S> | undefined;
    error: unknown;
    loading: boolean;
  }>({
    data: undefined,
    error: undefined,
    loading: true,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    api(path, { schema, signal: abort.signal }).then(
      (data) => {
        setState({ data, error: undefined, loading: false });
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setState((s) => ({ ...s, error, loading: false }));
      },
    );
    return () => {
      abort.abort();
    };
  }, [path, schema, version]);

  const reload = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);
  return { ...state, reload };
}
