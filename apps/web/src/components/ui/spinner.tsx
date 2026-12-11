import type { ReactNode } from 'react';

export function Spinner(): ReactNode {
  return <span className="spinner" aria-hidden="true" />;
}

/** A spinner with a line of text, announced politely. */
export function Loading({ children = 'Loading…' }: { children?: ReactNode }): ReactNode {
  return (
    <p className="loading" role="status">
      <Spinner />
      {children}
    </p>
  );
}
