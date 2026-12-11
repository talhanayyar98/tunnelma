import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ResearcherShell } from '../../../components/researcher/shell';

export const metadata: Metadata = { title: 'Research · Tunnelma' };

export default function ResearcherLayout({ children }: { children: ReactNode }): ReactNode {
  return <ResearcherShell>{children}</ResearcherShell>;
}
