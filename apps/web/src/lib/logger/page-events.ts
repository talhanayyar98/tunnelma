import type { PageState } from '@tunnelma/shared';

export interface PageHandlers {
  /** Every change, logged as a page.state event. */
  state(state: PageState): void;
  /** The page may be about to go away: hidden, closing or frozen. Save what is unsaved now. */
  leaving(): void;
  /** The page is back after being hidden or frozen; the device may have slept. */
  back(): void;
}

/** Watches the page's visibility, focus, network and lifecycle. Returns a function that stops it. */
export function watchPage(handlers: PageHandlers): () => void {
  const stop = new AbortController();
  const opts = { signal: stop.signal } as const;
  const on = (target: EventTarget, type: string, listener: () => void): void => {
    target.addEventListener(type, listener, opts);
  };

  on(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      handlers.state('hidden');
      handlers.leaving();
    } else {
      handlers.state('visible');
      handlers.back();
    }
  });
  on(window, 'focus', () => {
    handlers.state('focus');
  });
  on(window, 'blur', () => {
    handlers.state('blur');
  });
  on(window, 'online', () => {
    handlers.state('online');
  });
  on(window, 'offline', () => {
    handlers.state('offline');
  });
  on(window, 'pagehide', () => {
    handlers.state('pagehide');
    handlers.leaving();
  });
  on(window, 'pageshow', () => {
    handlers.state('pageshow');
    handlers.back();
  });
  // Page Lifecycle API (Chromium): a frozen tab may be discarded without further events.
  on(document, 'freeze', () => {
    handlers.state('freeze');
    handlers.leaving();
  });
  on(document, 'resume', () => {
    handlers.state('resume');
    handlers.back();
  });
  return () => {
    stop.abort();
  };
}
