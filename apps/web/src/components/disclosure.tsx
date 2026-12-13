import { CORE_DISCLOSURE, GROUP_DISCLOSURE } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { Icon } from './ui/icons';

/**
 * What is and isn't recorded. The consent screen and the "What's being recorded" panel share it;
 * `group` adds what group sessions record and what withdrawing leaves of the group's work.
 */
export function Disclosure({ group = false }: { group?: boolean }): ReactNode {
  const recorded = group
    ? [...CORE_DISCLOSURE.recorded, ...GROUP_DISCLOSURE.recorded]
    : CORE_DISCLOSURE.recorded;
  const notRecorded = group
    ? [...CORE_DISCLOSURE.notRecorded, ...GROUP_DISCLOSURE.notRecorded]
    : CORE_DISCLOSURE.notRecorded;
  return (
    <div className="disclosure">
      <div className="disclosure-list" data-kind="recorded">
        <h3>
          <Icon name="check-circle" /> Recorded
        </h3>
        <ul>
          {recorded.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div className="disclosure-list" data-kind="never">
        <h3>
          <Icon name="x-circle" /> Never recorded
        </h3>
        <ul>
          {notRecorded.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      {group && <p className="disclosure-note">{GROUP_DISCLOSURE.withdrawal}</p>}
    </div>
  );
}
