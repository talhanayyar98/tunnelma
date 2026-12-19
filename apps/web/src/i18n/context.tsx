'use client';

/**
 * The language of a participant's page, for every component under it. Pages without a provider,
 * such as the researchers' dashboard, get English.
 */
import type { StudyLanguage } from '@tunnelma/shared';
import { createContext, useContext, useEffect } from 'react';
import type { ReactNode } from 'react';

import type { Dictionary } from './language';
import { DICTIONARIES } from './language';

const LanguageContext = createContext<StudyLanguage>('en');

/** Sets the language of everything inside, and of the page itself for screen readers. */
export function LanguageProvider({
  language,
  children,
}: {
  language: StudyLanguage;
  children: ReactNode;
}): ReactNode {
  useEffect(() => {
    const root = document.documentElement;
    const before = root.lang;
    root.lang = language;
    return () => {
      root.lang = before;
    };
  }, [language]);
  return <LanguageContext value={language}>{children}</LanguageContext>;
}

export function useLanguage(): StudyLanguage {
  return useContext(LanguageContext);
}

/** The words of the page's language. */
export function useT(): Dictionary {
  return DICTIONARIES[useContext(LanguageContext)];
}

/** Names the browser tab in the page's language; the page's metadata gives the English name. */
export function useDocumentTitle(title: keyof Dictionary['titles']): void {
  const text = useT().titles[title];
  useEffect(() => {
    document.title = text;
  }, [text]);
}
