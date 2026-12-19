'use client';

import type { StudyLanguage } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { LanguageProvider, useDocumentTitle, useT } from '../../i18n/context';
import { PublicPage } from '../ui/site-header';
import { StateCard } from '../ui/state-card';

/** What happens now that the participant has withdrawn, in the study's language. */
export function WithdrawnCard({ language }: { language: StudyLanguage }): ReactNode {
  return (
    <LanguageProvider language={language}>
      <Withdrawn />
    </LanguageProvider>
  );
}

function Withdrawn(): ReactNode {
  const t = useT();
  useDocumentTitle('withdrawn');
  return (
    <PublicPage size="narrow">
      <StateCard icon="check-circle" title={t.withdraw.doneTitle}>
        <p>{t.withdraw.doneText}</p>
        <p>{t.withdraw.doneThanks}</p>
      </StateCard>
    </PublicPage>
  );
}
