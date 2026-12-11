import type { ReactNode } from 'react';

import { SessionView } from '../../../../../components/researcher/session-view';

export default async function SessionPage({
  params,
}: PageProps<'/researcher/sessions/[id]'>): Promise<ReactNode> {
  const { id } = await params;
  return <SessionView id={id} />;
}
