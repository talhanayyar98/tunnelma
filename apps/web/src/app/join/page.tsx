import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { JoinStart } from '../../components/consent/join-start';

export const metadata: Metadata = { title: 'Join a study · Tunnelma' };

export default async function JoinPage({ searchParams }: PageProps<'/join'>): Promise<ReactNode> {
  const { with: start } = await searchParams;
  return <JoinStart initial={start === 'personal' ? 'personal' : 'study'} />;
}
