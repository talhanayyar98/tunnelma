import type { ReactNode } from 'react';

import { Icon } from './icons';
import type { IconName } from './icons';

/** One message in the middle of the page: "Join the study first", "Saving your work…". */
export function StateCard({
  icon,
  tone,
  title,
  actions,
  children,
}: {
  icon: IconName;
  tone?: 'accent' | 'ok' | 'bad';
  title: string;
  actions?: ReactNode;
  children?: ReactNode;
}): ReactNode {
  return (
    <div className="state-card card">
      <span className="icon-badge" data-size="large" data-tone={tone}>
        <Icon name={icon} size={26} />
      </span>
      <h1>{title}</h1>
      {children}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}
