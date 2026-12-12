import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { PublicPage } from '../../../../components/ui/site-header';
import { StateCard } from '../../../../components/ui/state-card';

export const metadata: Metadata = { title: 'You have withdrawn · Tunnelma' };

/** Where a participant lands after withdrawing; this browser has already forgotten them. */
export default function WithdrawnPage(): ReactNode {
  return (
    <PublicPage size="narrow">
      <StateCard icon="check-circle" title="You have withdrawn from the study">
        <p>
          Everything recorded about you in this study will be deleted within 10 minutes. The
          research team keeps only your participant code and the time you withdrew.
        </p>
        <p>Thank you for your time. You can close this page.</p>
      </StateCard>
    </PublicPage>
  );
}
