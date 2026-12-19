'use client';

import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';

export function Spinner(): ReactNode {
  return <span className="spinner" aria-hidden="true" />;
}

/** A spinner with a line of text, announced politely. */
export function Loading({ children }: { children?: ReactNode }): ReactNode {
  const t = useT();
  return (
    <p className="loading" role="status">
      <Spinner />
      {children ?? t.common.loading}
    </p>
  );
}
