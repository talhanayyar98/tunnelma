'use client';

import type { GroupListItem, GroupMemberItem } from '@tunnelma/shared';
import { GroupListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { errorMessage } from '../../lib/api';
import { useApi } from '../../lib/use-api';
import { duration } from '../timeline/draw';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { groupHref, useStudy } from './study/study-frame';
import { TableSkeleton } from './study-list';

/** How long a group has worked: until it ended, or until now. */
export function groupLength(group: Pick<GroupListItem, 'formedAt' | 'endedAt'>): number {
  return (group.endedAt ? Date.parse(group.endedAt) : Date.now()) - Date.parse(group.formedAt);
}

/** How the group was formed, in a few words. */
export function formedBy(group: Pick<GroupListItem, 'formation' | 'team'>): string {
  return group.formation === 'manual' && group.team !== null
    ? `team ${String(group.team)}`
    : 'waiting room';
}

/** A member by colour, with their participant code. */
export function MemberName({ member }: { member: GroupMemberItem }): ReactNode {
  return (
    <span className="member-name" data-colour={member.label.toLowerCase()}>
      <span className="member-dot" aria-hidden="true" />
      {member.label} <span className="muted">{member.participantCode}</span>
      {member.withdrawn && <span className="tag">withdrew</span>}
    </span>
  );
}

/** The groups of the study whose pages these are. */
export function GroupList(): ReactNode {
  const { study } = useStudy();
  const { data, error } = useApi(`/studies/${study.id}/groups`, GroupListResponse);
  return (
    <>
      <div className="title-row">
        <h2>Groups</h2>
        {data && <span className="pill">{data.groups.length.toLocaleString('en')}</span>}
      </div>
      {error !== undefined && <Alert tone="error">{errorMessage(error)}</Alert>}
      {!data && error === undefined && <TableSkeleton />}
      {data?.groups.length === 0 && (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="users" size={26} />
          </span>
          <h2>No groups yet</h2>
          <p>
            Groups appear here once participants of a condition with group work start a session
            together. Set group work on the Conditions page.
          </p>
        </div>
      )}
      {data && data.groups.length > 0 && (
        <div className="table-card">
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Group</th>
                  <th className="num">Session</th>
                  <th>Condition</th>
                  <th>Members</th>
                  <th>Formed</th>
                  <th>Length</th>
                  <th>Status</th>
                  <th className="num">Tasks solved</th>
                </tr>
              </thead>
              <tbody>
                {data.groups.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <Link href={groupHref(study, g.code)}>{g.code}</Link>
                      {g.synthetic && <span className="tag">synthetic</span>}
                    </td>
                    <td className="num">{g.sessionIndex}</td>
                    <td>{g.conditionName}</td>
                    <td>
                      <ul className="member-names">
                        {g.members.map((m) => (
                          <li key={m.participantId}>
                            <MemberName member={m} />
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="muted nowrap">
                      {new Date(g.formedAt).toLocaleString()} · {formedBy(g)}
                    </td>
                    <td className="nowrap">{duration(groupLength(g))}</td>
                    <td>
                      {g.status === 'active' ? (
                        <span className="pill" data-tone="ok" data-live="true">
                          active
                        </span>
                      ) : (
                        <span className="pill">ended</span>
                      )}
                    </td>
                    <td className="num">
                      {g.tasksSolved}
                      {g.tasks > 0 && ` of ${String(g.tasks)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
