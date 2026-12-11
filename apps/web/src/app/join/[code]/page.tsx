import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ConsentForm } from '../../../components/consent/consent-form';
import { PublicPage } from '../../../components/ui/site-header';
import { JOIN_STEPS, Stepper } from '../../../components/ui/stepper';

export const metadata: Metadata = { title: 'Consent · Tunnelma' };

export default async function ConsentPage({
  params,
}: PageProps<'/join/[code]'>): Promise<ReactNode> {
  const { code } = await params;
  return (
    <PublicPage>
      <Stepper steps={JOIN_STEPS} current={1} />
      <ConsentForm code={code.toUpperCase()} />
    </PublicPage>
  );
}
