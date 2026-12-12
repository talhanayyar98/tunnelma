'use client';

import type { StudySummary } from '@tunnelma/shared';
import { StudyListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

import { errorMessage } from '../../lib/api';
import { useApi } from '../../lib/use-api';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { useCanEdit } from './shell';

export function StudyList(): ReactNode {
  const { data, error } = useApi('/studies', StudyListResponse);
  const canEdit = useCanEdit();
  const studies = data?.studies ?? [];
  return (
    <>
      <div className="title-row">
        <h1>Studies</h1>
        {canEdit && (
          <div className="actions">
            <Link className="button primary" href="/researcher/studies/new">
              <Icon name="plus" /> New study
            </Link>
          </div>
        )}
        <p className="lead">Set up studies, share their join codes and follow the sessions.</p>
      </div>
      {error !== undefined && <Alert tone="error">{errorMessage(error)}</Alert>}
      {!data && error === undefined && <TableSkeleton />}
      {data && studies.length === 0 && (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="beaker" size={26} />
          </span>
          <h2>No studies yet</h2>
          <p>
            {canEdit
              ? 'Create a study, add tasks, then open it and give participants its join code.'
              : 'When researchers create studies, they appear here.'}
          </p>
          {canEdit && (
            <Link className="button primary" href="/researcher/studies/new">
              <Icon name="plus" /> New study
            </Link>
          )}
        </div>
      )}
      {studies.length > 0 && (
        <>
          <Stats studies={studies} />
          <div className="table-card">
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Mode</th>
                    <th>Status</th>
                    <th>Join code</th>
                    <th className="num">Participants</th>
                    <th className="num">Sessions</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {studies.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link href={`/researcher/studies/${s.slug}`}>{s.title}</Link>
                        {s.synthetic && <span className="tag">demo</span>}
                      </td>
                      <td>
                        <span className="chip">
                          <Icon name={s.mode === 'lab' ? 'beaker' : 'book'} size={14} />
                          {s.mode}
                        </span>
                      </td>
                      <td>
                        <span className="pill" data-status={s.status}>
                          {s.status}
                        </span>
                      </td>
                      <td>
                        <code className="code-chip">{s.joinCode}</code>
                      </td>
                      <td className="num">{s.participants}</td>
                      <td className="num">
                        <Link href={`/researcher/studies/${s.slug}/sessions`}>{s.sessions}</Link>
                      </td>
                      <td className="muted nowrap">{new Date(s.updatedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Stats({ studies }: { studies: StudySummary[] }): ReactNode {
  const tiles: { icon: IconName; value: number; label: string }[] = [
    { icon: 'beaker', value: studies.length, label: 'Studies' },
    {
      icon: 'activity',
      value: studies.filter((s) => s.status === 'active').length,
      label: 'Open now',
    },
    {
      icon: 'users',
      value: studies.reduce((sum, s) => sum + s.participants, 0),
      label: 'Participants',
    },
    { icon: 'clock', value: studies.reduce((sum, s) => sum + s.sessions, 0), label: 'Sessions' },
  ];
  return (
    <div className="stats">
      {tiles.map((tile, i) => (
        <div key={tile.label} className="stat" style={{ '--i': i } as CSSProperties}>
          <span className="icon-badge">
            <Icon name={tile.icon} size={20} />
          </span>
          <div>
            <strong>{tile.value.toLocaleString('en')}</strong>
            <span>{tile.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Grey bars where the table will be, while it loads. */
export function TableSkeleton({ rows = 4 }: { rows?: number }): ReactNode {
  return (
    <div className="table-card" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row">
          <span className="skeleton" style={{ width: `${String(70 - i * 9)}%` }} />
        </div>
      ))}
    </div>
  );
}
