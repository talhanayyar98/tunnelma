import type { ReactNode } from 'react';

import { Icon } from './icons';
import type { IconName } from './icons';

type Tone = 'info' | 'success' | 'warning' | 'error';

const ICON: Record<Tone, IconName> = {
  info: 'info',
  success: 'check-circle',
  warning: 'alert',
  error: 'alert',
};

/** A message in the page. Errors are announced at once (role "alert"); the others are not. */
export function Alert({
  tone = 'info',
  title,
  role,
  id,
  children,
}: {
  tone?: Tone;
  title?: string;
  role?: 'alert' | 'status';
  id?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div
      className="alert"
      data-tone={tone}
      role={role ?? (tone === 'error' ? 'alert' : undefined)}
      id={id}
    >
      <Icon name={ICON[tone]} />
      <div>
        {title && <strong>{title}</strong>}
        {children}
      </div>
    </div>
  );
}
