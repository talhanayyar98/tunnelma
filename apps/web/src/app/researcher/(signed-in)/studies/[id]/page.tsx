import type { ReactNode } from 'react';

import { StudyEditor } from '../../../../../components/researcher/study-editor';

export default async function StudyPage({
  params,
}: PageProps<'/researcher/studies/[id]'>): Promise<ReactNode> {
  const { id } = await params;
  return <StudyEditor id={id} />;
}
