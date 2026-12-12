import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { StudyLoader } from '../../../../components/study/study-loader';

export const metadata: Metadata = { title: 'Tasks · Tunnelma' };

export default async function SessionRoute({
  params,
}: PageProps<'/study/[study]/session'>): Promise<ReactNode> {
  const { study } = await params;
  return <StudyLoader study={study} />;
}
