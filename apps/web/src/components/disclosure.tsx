import { CORE_DISCLOSURE } from '@tunnelma/shared';
import type { ReactNode } from 'react';

/** What is and isn't recorded. The consent screen and the "What's being recorded" panel share it. */
export function Disclosure(): ReactNode {
  return (
    <div className="disclosure">
      <div>
        <h3>Recorded</h3>
        <ul>
          {CORE_DISCLOSURE.recorded.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3>Never recorded</h3>
        <ul>
          {CORE_DISCLOSURE.notRecorded.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
