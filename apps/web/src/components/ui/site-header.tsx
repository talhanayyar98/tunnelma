'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { Icon } from './icons';
import { Brand } from './logo';

/** The bar at the top of every page: logo on the left, then navigation and the page's own items. */
export function SiteHeader({
  brandHref,
  tag,
  nav,
  end,
}: {
  brandHref?: string | null;
  tag?: string;
  nav?: ReactNode;
  end?: ReactNode;
}): ReactNode {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Brand href={brandHref} tag={tag} />
        {nav}
        {end && <div className="header-end">{end}</div>}
      </div>
    </header>
  );
}

const PUBLIC_LINKS = [
  { href: '/join', label: 'Join a study', icon: 'key' },
  { href: '/researcher/login', label: 'Researcher login', icon: 'log-in' },
] as const;

/** Links on the pages anyone can open. */
export function PublicNav(): ReactNode {
  const pathname = usePathname();
  return (
    <nav className="site-nav header-end" aria-label="Main">
      {PUBLIC_LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={pathname.startsWith(link.href) ? 'page' : undefined}
        >
          <Icon name={link.icon} size={16} /> {link.label}
        </Link>
      ))}
    </nav>
  );
}

/** Header, content and footer of the pages anyone can open. */
export function PublicPage({
  size,
  children,
}: {
  size?: 'narrow' | 'wide' | 'full';
  children: ReactNode;
}): ReactNode {
  return (
    <>
      <SiteHeader nav={<PublicNav />} />
      <main className="page" data-size={size}>
        {children}
      </main>
      <footer className="site-footer">
        <Icon name="lock" size={14} /> Participants never give a name or email: they take part under
        a code.
      </footer>
    </>
  );
}
