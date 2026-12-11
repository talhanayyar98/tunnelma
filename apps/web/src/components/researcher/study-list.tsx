'use client';

import { StudyListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { errorMessage } from '../../lib/api';
import { useApi } from '../../lib/use-api';
import { useCanEdit } from './shell';

export function StudyList(): ReactNode {
  const { data, error } = useApi('/studies', StudyListResponse);
  const canEdit = useCanEdit();
  return (
    <>
      <div className="title-row">
        <h1>Studies</h1>
        {canEdit && (
          <Link className="button primary" href="/researcher/studies/new">
            New study
          </Link>
        )}
      </div>
      {error !== undefined && <p role="alert">{errorMessage(error)}</p>}
      {data?.studies.length === 0 && <p className="muted">No studies yet.</p>}
      {data && data.studies.length > 0 && (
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
            {data.studies.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link href={`/researcher/studies/${s.id}`}>{s.title}</Link>
                  {s.synthetic && <span className="tag">demo</span>}
                </td>
                <td>{s.mode}</td>
                <td>
                  <span className="tag" data-status={s.status}>
                    {s.status}
                  </span>
                </td>
                <td>
                  <code>{s.joinCode}</code>
                </td>
                <td className="num">{s.participants}</td>
                <td className="num">
                  <Link href={`/researcher/studies/${s.id}/sessions`}>{s.sessions}</Link>
                </td>
                <td>{new Date(s.updatedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
