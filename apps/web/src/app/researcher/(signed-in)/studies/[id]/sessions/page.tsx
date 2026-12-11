import type { ReactNode } from 'react';

import { SessionList } from '../../../../../../components/researcher/session-list';

export default async function SessionsPage({
  params,
}: PageProps<'/researcher/studies/[id]/sessions'>): Promise<ReactNode> {
  const { id } = await params;
  return <SessionList studyId={id} />;
}
