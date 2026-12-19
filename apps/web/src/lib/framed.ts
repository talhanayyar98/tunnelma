import { useSyncExternalStore } from 'react';

/**
 * Whether this page is shown inside another page's frame, such as a course platform's
 * (EMBED_ORIGINS, docs/integrations.md). Comparing the windows is allowed across origins.
 */
export function isFramed(): boolean {
  return window.self !== window.top;
}

const noChanges = (): (() => void) => () => undefined;

/** isFramed for rendering: false on the server, where there is no window. */
export function useFramed(): boolean {
  return useSyncExternalStore(noChanges, isFramed, () => false);
}
