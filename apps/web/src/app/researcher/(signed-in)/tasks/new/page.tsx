import type { ReactNode } from 'react';

import { NewTaskPage } from '../../../../../components/researcher/tasks/task-editor';

export default async function NewTaskRoute({
  searchParams,
}: PageProps<'/researcher/tasks/new'>): Promise<ReactNode> {
  const { from } = await searchParams;
  return <NewTaskPage from={typeof from === 'string' ? from : null} />;
}
