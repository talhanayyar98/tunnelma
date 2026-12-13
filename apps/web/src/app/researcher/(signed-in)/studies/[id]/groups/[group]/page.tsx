import type { ReactNode } from 'react';

import { GroupView } from '../../../../../../../components/researcher/group-view';

export default async function GroupPage({
  params,
}: PageProps<'/researcher/studies/[id]/groups/[group]'>): Promise<ReactNode> {
  const { group } = await params;
  return <GroupView code={group} />;
}
