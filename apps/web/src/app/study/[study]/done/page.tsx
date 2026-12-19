import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { DoneLoader } from '../../../../components/study/study-loader';

export const metadata: Metadata = { title: 'Thank you · Tunnelma' };

export default async function DonePage({
  params,
}: PageProps<'/study/[study]/done'>): Promise<ReactNode> {
  const { study } = await params;
  return <DoneLoader study={study} />;
}
