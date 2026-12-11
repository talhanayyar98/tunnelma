import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ConsentForm } from '../../../components/consent/consent-form';

export const metadata: Metadata = { title: 'Consent · Tunnelma' };

export default async function ConsentPage({
  params,
}: PageProps<'/join/[code]'>): Promise<ReactNode> {
  const { code } = await params;
  return (
    <main>
      <ConsentForm code={code.toUpperCase()} />
    </main>
  );
}
