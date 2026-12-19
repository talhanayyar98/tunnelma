'use client';

import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { Icon } from '../ui/icons';
import { StateCard } from '../ui/state-card';

/**
 * Shown instead of a lab study inside a course platform's frame: the camera needs the platform
 * page's permission, and mouse features see only the frame. The same address opens in a new tab.
 */
export function OwnTabCard({ text }: { text: string }): ReactNode {
  const t = useT();
  return (
    <StateCard
      icon="link"
      tone="accent"
      title={t.ownTab.title}
      actions={
        <a
          className="button primary"
          href={window.location.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.ownTab.open} <Icon name="arrow-right" />
        </a>
      }
    >
      <p>{text}</p>
    </StateCard>
  );
}
