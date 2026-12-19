import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';

import { JoinStart } from '../../components/consent/join-start';
import { languageFromHeader } from '../../i18n/language';

export const metadata: Metadata = { title: 'Join a study · Tunnelma' };

/** No study is known yet, so the page follows the browser's language (ADR 0021). */
export default async function JoinPage({ searchParams }: PageProps<'/join'>): Promise<ReactNode> {
  const [{ with: start }, request] = await Promise.all([searchParams, headers()]);
  return (
    <JoinStart
      initial={start === 'personal' ? 'personal' : 'study'}
      language={languageFromHeader(request.get('accept-language'))}
    />
  );
}
