import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';

import { ToastProvider } from '../components/ui/toast';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/ui.css';
import '../styles/participant.css';
import '../styles/focus.css';
import '../styles/researcher.css';

/*
 * Google Sans, served from this server: its Latin files are in src/fonts (SIL Open Font License,
 * src/fonts/OFL.txt), so pages fetch nothing from other sites and builds work offline. Other
 * scripts fall back to the system font.
 */
const googleSans = localFont({
  src: [
    { path: '../fonts/GoogleSans-latin.woff2', weight: '400 700', style: 'normal' },
    { path: '../fonts/GoogleSans-Italic-latin.woff2', weight: '400 700', style: 'italic' },
  ],
  variable: '--font-google-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Tunnelma',
  description: 'An open research platform for studying emotions in collaborative programming.',
};

export const viewport: Viewport = { themeColor: '#6d3fe8' };

export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="en" className={googleSans.variable}>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
