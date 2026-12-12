'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

import { PublicPage, SiteHeader } from '../ui/site-header';
import { Loading } from '../ui/spinner';

const StudyPage = dynamic(() => import('./study-page'), {
  ssr: false,
  loading: () => (
    <div className="theme-focus focus-frame">
      <SiteHeader brandHref={null} />
      <main className="page">
        <Loading />
      </main>
    </div>
  ),
});

export function StudyLoader({ studyId }: { studyId: string }): ReactNode {
  return <StudyPage studyId={studyId} />;
}

const ProgressPage = dynamic(() => import('./progress-page'), {
  ssr: false,
  loading: () => (
    <PublicPage size="narrow">
      <Loading />
    </PublicPage>
  ),
});

/** The participant's progress; it reads the participant from localStorage. */
export function ProgressLoader({ studyId }: { studyId: string }): ReactNode {
  return <ProgressPage studyId={studyId} />;
}

const DoneCard = dynamic(() => import('./done-card'), { ssr: false, loading: () => <Loading /> });

/** The thank-you card; it reads what to show from sessionStorage. */
export function DoneLoader({ studyId }: { studyId: string }): ReactNode {
  return <DoneCard studyId={studyId} />;
}
