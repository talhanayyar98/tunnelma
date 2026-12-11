import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { DoneLoader } from '../../../../components/study/study-loader';
import { PublicPage } from '../../../../components/ui/site-header';
import { JOIN_STEPS, Stepper } from '../../../../components/ui/stepper';

export const metadata: Metadata = { title: 'Thank you · Tunnelma' };

export default async function DonePage({
  params,
}: PageProps<'/study/[studyId]/done'>): Promise<ReactNode> {
  const { studyId } = await params;
  return (
    <PublicPage size="narrow">
      <Stepper steps={JOIN_STEPS} current={JOIN_STEPS.length} />
      <DoneLoader studyId={studyId} />
    </PublicPage>
  );
}
