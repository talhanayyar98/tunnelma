import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';

import { ConsentForm } from '../../../components/consent/consent-form';
import { languageFromHeader } from '../../../i18n/language';

export const metadata: Metadata = { title: 'Consent · Tunnelma' };

/** The study's language once it has loaded; the browser's until then (ADR 0021). */
export default async function ConsentPage({
  params,
}: PageProps<'/join/[code]'>): Promise<ReactNode> {
  const [{ code }, request] = await Promise.all([params, headers()]);
  return (
    <ConsentForm
      code={code.toUpperCase()}
      language={languageFromHeader(request.get('accept-language'))}
    />
  );
}
