import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AccountsPanel } from '../../../../components/researcher/accounts';

export const metadata: Metadata = { title: 'Accounts · Tunnelma' };

export default function AccountsPage(): ReactNode {
  return <AccountsPanel />;
}
