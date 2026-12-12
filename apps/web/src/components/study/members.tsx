import type { LiveGroup } from '@tunnelma/shared';
import type { ReactNode } from 'react';

/**
 * The group in the header: each member by colour name ("You" for this member), whether they are
 * online or have finished, and the driver when the condition has roles.
 */
export function Members({ group, online }: { group: LiveGroup; online: boolean }): ReactNode {
  return (
    <ul className="members" aria-label="Your group">
      {group.members.map((m) => {
        const you = m.participantId === group.you;
        const state = m.finished
          ? 'finished'
          : (you ? online : online && m.online)
            ? 'online'
            : 'offline';
        const driver = group.driverId === m.participantId;
        return (
          <li
            key={m.participantId}
            className="member"
            data-colour={m.label.toLowerCase()}
            data-state={state}
            title={`${you ? `You (${m.label})` : m.label}: ${STATE_TEXT[state]}`}
          >
            <span className="member-dot" aria-hidden="true" />
            {you ? 'You' : m.label}
            {driver && <span className="member-role">driver</span>}
            <span className="visually-hidden">, {STATE_TEXT[state]}</span>
          </li>
        );
      })}
    </ul>
  );
}

const STATE_TEXT = {
  online: 'online',
  offline: 'not connected',
  finished: 'has finished',
} as const;
