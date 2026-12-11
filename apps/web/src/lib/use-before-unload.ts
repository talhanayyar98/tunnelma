'use client';

import { useEffect } from 'react';

/**
 * While `when` is true, closing or reloading the tab asks first. Browsers show their own wording
 * and only after the person has interacted with the page. In-app navigation is not covered.
 */
export function useBeforeUnload(when: boolean): void {
  useEffect(() => {
    if (!when) return;
    const ask = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => {
      window.removeEventListener('beforeunload', ask);
    };
  }, [when]);
}
