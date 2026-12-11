import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { StudyLoader } from '../../../components/study/study-loader';

export const metadata: Metadata = { title: 'Tasks · Tunnelma' };

export default async function StudyRoute({
  params,
}: PageProps<'/study/[studyId]'>): Promise<ReactNode> {
  const { studyId } = await params;
  return <StudyLoader studyId={studyId} />;
}
