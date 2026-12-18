import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AccountPanel } from '../../../../components/researcher/account';

export const metadata: Metadata = { title: 'Your account · Tunnelma' };

export default function AccountPage(): ReactNode {
  return <AccountPanel />;
}
