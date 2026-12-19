'use client';

import type { LiveGroup } from '@tunnelma/shared';
import { MEMBER_LABEL_NAMES } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { useLanguage, useT } from '../../i18n/context';

/**
 * The group in the header: each member by colour name ("You" for this member), whether they are
 * online or have finished, and the driver when the condition has roles. The colour comes from the
 * English label, which is what the data keeps; the name is in the page's language.
 */
export function Members({ group, online }: { group: LiveGroup; online: boolean }): ReactNode {
  const t = useT();
  const language = useLanguage();
  return (
    <ul className="members" aria-label={t.members.label}>
      {group.members.map((m) => {
        const you = m.participantId === group.you;
        const state = m.finished
          ? 'finished'
          : (you ? online : online && m.online)
            ? 'online'
            : 'offline';
        const driver = group.driverId === m.participantId;
        const name = MEMBER_LABEL_NAMES[language][m.label];
        const stateText = t.members.state[state];
        return (
          <li
            key={m.participantId}
            className="member"
            data-colour={m.label.toLowerCase()}
            data-state={state}
            title={`${you ? t.members.youAs(name) : name}: ${stateText}`}
          >
            <span className="member-dot" aria-hidden="true" />
            {you ? t.members.you : name}
            {driver && <span className="member-role">{t.members.driver}</span>}
            <span className="visually-hidden">, {stateText}</span>
          </li>
        );
      })}
    </ul>
  );
}
