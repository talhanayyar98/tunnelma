import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { ToastProvider } from '../components/ui/toast';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/ui.css';
import '../styles/participant.css';
import '../styles/focus.css';
import '../styles/researcher.css';

export const metadata: Metadata = {
  title: 'Tunnelma',
  description: 'An open research platform for studying emotions in collaborative programming.',
};

export const viewport: Viewport = { themeColor: '#4f46e5' };

export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
