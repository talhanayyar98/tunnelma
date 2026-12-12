import type { ReactNode } from 'react';

import { StudyFrame } from '../../../../../components/researcher/study/study-frame';

export default async function StudyLayout({
  params,
  children,
}: LayoutProps<'/researcher/studies/[id]'>): Promise<ReactNode> {
  const { id } = await params;
  return (
    <StudyFrame key={id} idOrSlug={id}>
      {children}
    </StudyFrame>
  );
}
