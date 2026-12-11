import type { ReactNode } from 'react';

import { TaskEditorPage } from '../../../../../components/researcher/tasks/task-editor';

export default async function TaskPage({
  params,
}: PageProps<'/researcher/tasks/[id]'>): Promise<ReactNode> {
  const { id } = await params;
  return <TaskEditorPage key={id} id={id} />;
}
