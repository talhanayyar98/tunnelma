import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * The Tunnelma mark: a tunnel with a warm spark of light inside, on the brand gradient.
 * "Tunnelma" is Finnish for mood or atmosphere. app/icon.svg is the same drawing, for the
 * browser tab.
 */
export function LogoMark({ size = 32 }: { size?: number }): ReactNode {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32">
        <path
          d="M8.5 25.5V16.5a7.5 7.5 0 0 1 15 0v9"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle className="logo-glow" cx="16" cy="19.2" r="4.6" fill="#fde68a" opacity="0.4" />
        <path
          className="logo-spark"
          d="M16 14.6c0 2.5 2.1 4.6 4.6 4.6-2.5 0-4.6 2.1-4.6 4.6 0-2.5-2.1-4.6-4.6-4.6 2.5 0 4.6-2.1 4.6-4.6z"
          fill="#fff7d6"
        />
        <path
          className="logo-twinkle"
          d="M25.6 3.6c0 1.2 1 2.2 2.2 2.2-1.2 0-2.2 1-2.2 2.2 0-1.2-1-2.2-2.2-2.2 1.2 0 2.2-1 2.2-2.2z"
          fill="#ffffff"
        />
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
