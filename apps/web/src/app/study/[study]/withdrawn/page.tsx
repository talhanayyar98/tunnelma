import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { WithdrawnCard } from '../../../../components/study/withdrawn-card';

export const metadata: Metadata = { title: 'You have withdrawn · Tunnelma' };

/** Where a participant lands after withdrawing; this browser has already forgotten them. */
export default async function WithdrawnPage({
  searchParams,
}: PageProps<'/study/[study]/withdrawn'>): Promise<ReactNode> {
  const { lang } = await searchParams;
  return <WithdrawnCard language={lang === 'fi' ? 'fi' : 'en'} />;
}
