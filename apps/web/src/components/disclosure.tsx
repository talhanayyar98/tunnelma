import type { LlmProviderId } from '@tunnelma/shared';
import { CORE_DISCLOSURE, generatedHintsDisclosure, GROUP_DISCLOSURE } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { Icon } from './ui/icons';

/**
 * What is and isn't recorded. The consent screen and the "What's being recorded" panel share it;
 * `group` adds what group sessions record and what withdrawing leaves of the group's work;
 * `generatedHints` adds what is sent to the provider that writes hints.
 */
export function Disclosure({
  group = false,
  generatedHints = null,
}: {
  group?: boolean;
  generatedHints?: LlmProviderId | null;
}): ReactNode {
  const recorded = [
    ...CORE_DISCLOSURE.recorded,
    ...(group ? GROUP_DISCLOSURE.recorded : []),
    ...(generatedHints ? [generatedHintsDisclosure(generatedHints)] : []),
  ];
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
