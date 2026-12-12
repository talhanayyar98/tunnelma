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
  {
    href: '/researcher/login',
    label: 'Researcher login',
    short: 'Log in',
    icon: 'log-in',
    cta: false,
  },
  { href: '/join', label: 'Join a study', short: 'Join', icon: 'key', cta: true },
] as const;

/** Links on the pages anyone can open; joining, the main way in, is a button. */
export function PublicNav(): ReactNode {
  const pathname = usePathname();
  return (
    <nav className="site-nav header-end" aria-label="Main">
      {PUBLIC_LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={link.cta ? 'nav-cta' : undefined}
          aria-current={pathname.startsWith(link.href) ? 'page' : undefined}
        >
          <Icon name={link.icon} size={16} />
          <span className="nav-label">{link.label}</span>
          <span className="nav-label-short">{link.short}</span>
        </Link>
      ))}
    </nav>
  );
}

/**
 * Header, content and footer of the pages anyone can open. `backdrop` is decoration drawn behind
 * the top of the page, under the header and the content.
 */
export function PublicPage({
  size,
  backdrop,
  children,
}: {
  size?: 'narrow' | 'wide' | 'full';
  backdrop?: ReactNode;
  children: ReactNode;
}): ReactNode {
  return (
    <>
      {backdrop && (
        <div className="page-backdrop" aria-hidden="true">
          {backdrop}
        </div>
      )}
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
