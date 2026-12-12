import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { StudyLoader } from '../../../../components/study/study-loader';

export const metadata: Metadata = { title: 'Tasks · Tunnelma' };

export default async function SessionRoute({
  params,
}: PageProps<'/study/[studyId]/session'>): Promise<ReactNode> {
  const { studyId } = await params;
  return <StudyLoader studyId={studyId} />;
}
