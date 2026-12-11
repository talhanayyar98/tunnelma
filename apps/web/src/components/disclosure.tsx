import { CORE_DISCLOSURE } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { Icon } from './ui/icons';

/** What is and isn't recorded. The consent screen and the "What's being recorded" panel share it. */
export function Disclosure(): ReactNode {
  return (
    <div className="disclosure">
      <div className="disclosure-list" data-kind="recorded">
        <h3>
          <Icon name="check-circle" /> Recorded
        </h3>
        <ul>
          {CORE_DISCLOSURE.recorded.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div className="disclosure-list" data-kind="never">
        <h3>
          <Icon name="x-circle" /> Never recorded
        </h3>
        <ul>
          {CORE_DISCLOSURE.notRecorded.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
