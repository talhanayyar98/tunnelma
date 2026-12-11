'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

const StudyPage = dynamic(() => import('./study-page'), {
  ssr: false,
  loading: () => (
    <main>
      <p role="status">Loading…</p>
    </main>
  ),
});

export function StudyLoader({ studyId }: { studyId: string }): ReactNode {
  return <StudyPage studyId={studyId} />;
}
