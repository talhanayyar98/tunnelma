import type { ReactNode } from 'react';

import { TaskSetEditor } from '../../../../../components/researcher/task-sets/task-set-editor';

export default async function TaskSetPage({
  params,
}: PageProps<'/researcher/task-sets/[id]'>): Promise<ReactNode> {
  const { id } = await params;
  return <TaskSetEditor key={id} id={id} />;
}
