'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

import { SiteHeader } from '../ui/site-header';
import { Loading } from '../ui/spinner';

const StudyPage = dynamic(() => import('./study-page'), {
  ssr: false,
  loading: () => (
    <>
      <SiteHeader brandHref={null} />
      <main className="page">
        <Loading />
      </main>
    </>
  ),
});

export function StudyLoader({ studyId }: { studyId: string }): ReactNode {
  return <StudyPage studyId={studyId} />;
}
