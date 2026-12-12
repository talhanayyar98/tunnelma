import type { ReactNode } from 'react';

import { SessionView } from '../../../../../../../components/researcher/session-view';

export default async function SessionPage({
  params,
}: PageProps<'/researcher/studies/[id]/sessions/[session]'>): Promise<ReactNode> {
  const { session } = await params;
  return <SessionView name={session} />;
}
