import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ProgressLoader } from '../../../components/study/study-loader';

export const metadata: Metadata = { title: 'Your sessions · Tunnelma' };

export default async function StudyRoute({
  params,
}: PageProps<'/study/[studyId]'>): Promise<ReactNode> {
  const { studyId } = await params;
  return <ProgressLoader studyId={studyId} />;
}
