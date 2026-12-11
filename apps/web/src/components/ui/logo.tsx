import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * The Tunnelma mark: a tunnel with a warm light inside. "Tunnelma" is Finnish for mood or
 * atmosphere. app/icon.svg is the same drawing, for the browser tab.
 */
export function LogoMark({ size = 32 }: { size?: number }): ReactNode {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32">
        <path
          d="M8.5 25V16.5a7.5 7.5 0 0 1 15 0V25"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle className="logo-glow" cx="16" cy="18" r="4.4" fill="#f59e0b" opacity="0.35" />
        <circle cx="16" cy="18" r="2.6" fill="#fbbf24" />
      </svg>
    </span>
  );
}

/** Logo and name; a link home unless `href` is null (the task view, where leaving is a choice). */
export function Brand({
  href = '/',
  tag,
}: {
  href?: string | null | undefined;
  tag?: string | undefined;
}): ReactNode {
  const content = (
    <>
      <LogoMark />
      <span className="wordmark">Tunnelma</span>
      {tag && <span className="brand-tag">{tag}</span>}
    </>
  );
  if (href === null) return <span className="brand">{content}</span>;
  return (
    <Link href={href} className="brand">
      {content}
    </Link>
  );
}
