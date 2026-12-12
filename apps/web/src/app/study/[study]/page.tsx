import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ProgressLoader } from '../../../components/study/study-loader';

export const metadata: Metadata = { title: 'Your sessions · Tunnelma' };

export default async function StudyRoute({
  params,
}: PageProps<'/study/[study]'>): Promise<ReactNode> {
  const { study } = await params;
  return <ProgressLoader study={study} />;
}
