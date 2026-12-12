'use client';

import { TaskSetListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { errorMessage } from '../../../lib/api';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { Icon } from '../../ui/icons';
import { useCanEdit } from '../shell';
import { TableSkeleton } from '../study-list';
import { ImportDialog } from '../tasks/import-dialog';

type StatusFilter = 'active' | 'archived' | 'all';

const STATUS_LABEL: Record<StatusFilter, string> = {
  active: 'In use',
  archived: 'Archived',
  all: 'All',
};

export function TaskSetList(): ReactNode {
  const router = useRouter();
  const canEdit = useCanEdit();
  const [status, setStatus] = useState<StatusFilter>('active');
  const { data, error, reload } = useApi(`/task-sets?status=${status}`, TaskSetListResponse);
  const [importing, setImporting] = useState(false);
  const sets = data?.taskSets ?? [];

  return (
    <>
      <div className="title-row">
        <h1>Task sets</h1>
        {canEdit && (
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                setImporting(true);
              }}
            >
              <Icon name="upload" /> Import YAML
            </button>
            <Link className="button primary" href="/researcher/task-sets/new">
              <Icon name="plus" /> New task set
            </Link>
          </div>
        )}
        <p className="lead">
          Ordered lists of tasks. Each session of a study uses one, so every condition gets the same
          tasks in the same order.
        </p>
      </div>

      <div className="filters">
        <div className="segmented" role="group" aria-label="Status">
          {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              onClick={() => {
                setStatus(s);
              }}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {error !== undefined && <Alert tone="error">{errorMessage(error)}</Alert>}
      {!data && error === undefined && <TableSkeleton />}
      {data && sets.length === 0 && (
        <div className="card empty">
          <span className="icon-badge" data-size="large">
            <Icon name="layers" size={26} />
          </span>
          <h2>{status === 'active' ? 'No task sets yet' : 'No task sets here'}</h2>
          <p>
            {status === 'active'
              ? 'Put tasks from the library in order, then use the set in a study’s sessions.'
              : 'Archived task sets appear here.'}
          </p>
          {canEdit && status === 'active' && (
            <Link className="button primary" href="/researcher/task-sets/new">
              <Icon name="plus" /> New task set
            </Link>
          )}
        </div>
      )}
      {sets.length > 0 && (
        <div className="table-card">
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th className="num">Tasks</th>
                  <th className="num">Studies</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {sets.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/researcher/task-sets/${s.slug}`}>{s.title}</Link>
                      {s.archivedAt && <span className="tag">archived</span>}
                      {s.description && <span className="cell-sub">{s.description}</span>}
                    </td>
                    <td className="num">{s.taskIds.length}</td>
                    <td className="num">{s.studies}</td>
                    <td className="muted nowrap">{new Date(s.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ImportDialog
        open={importing}
        onClose={() => {
          setImporting(false);
        }}
        onImported={(result) => {
          setImporting(false);
          if (result.taskSet?.slug) router.push(`/researcher/task-sets/${result.taskSet.slug}`);
          else reload();
        }}
      />
    </>
  );
}
