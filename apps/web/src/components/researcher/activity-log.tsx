'use client';

import type { AuditEntry } from '@tunnelma/shared';
import type { StudySummary } from '@tunnelma/shared';
import { AuditResponse, StudyListResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { ACTION_LABEL, actorName } from '../../lib/audit';
import { readableDateTime } from '../../lib/dates';
import { useApi } from '../../lib/use-api';
import { Alert } from '../ui/alert';
import { Spinner } from '../ui/spinner';
import { TableSkeleton } from './study-list';

/** Everyone's activity, for admins, with the study each entry is about. */
export function AllActivity(): ReactNode {
  const studies = useApi('/studies', StudyListResponse);
  return (
    <ActivityLog studyId={null} studyOf={(id) => studies.data?.studies.find((s) => s.id === id)} />
  );
}

/**
 * The activity log, newest first: one study's, or (`studyId` null) everyone's. Entries are never
 * deleted, not even when the data they are about is.
 */
export function ActivityLog({
  studyId,
  studyOf = () => undefined,
}: {
  studyId: string | null;
  /** The study an entry is about, for its title and link; undefined if it was deleted. */
  studyOf?: (studyId: string) => Pick<StudySummary, 'slug' | 'title'> | undefined;
}): ReactNode {
  const query = studyId ? `?studyId=${studyId}` : '';
  const first = useApi(`/audit${query}`, AuditResponse);
  const [older, setOlder] = useState<{ entries: AuditEntry[]; next: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (first.error !== undefined) return <Alert tone="error">{errorMessage(first.error)}</Alert>;
  if (!first.data) return <TableSkeleton />;
  const entries = [...first.data.entries, ...(older?.entries ?? [])];
  const next = older ? older.next : first.data.next;

  const loadMore = async (): Promise<void> => {
    if (!next) return;
    setLoading(true);
    setProblem(null);
    try {
      const page = await api(`/audit${query}${query ? '&' : '?'}before=${next}`, {
        schema: AuditResponse,
      });
      setOlder({ entries: [...(older?.entries ?? []), ...page.entries], next: page.next });
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  if (entries.length === 0) return <p className="muted">Nothing has happened yet.</p>;
  return (
    <>
      <div className="table-scroll">
        <table className="data activity">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              {!studyId && <th>Study</th>}
              <th>About</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} data-testid="activity-entry">
                <td className="nowrap muted">{readableDateTime(e.at)}</td>
                <td>
                  {actorName(e)}
                  {!e.actor && <span className="tag">automatic</span>}
                </td>
                <td>{ACTION_LABEL[e.action]}</td>
                {!studyId && (
                  <td>
                    {e.studyId ? (
                      <Link
                        href={`/researcher/studies/${studyOf(e.studyId)?.slug ?? e.studyId}/activity`}
                      >
                        {studyOf(e.studyId)?.title ?? 'A deleted study'}
                      </Link>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                )}
                <td>
                  <strong>{e.target.label}</strong>
                  {e.details && <span className="muted small activity-details">{e.details}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {problem && <Alert tone="error">{problem}</Alert>}
      {next && (
        <div className="actions">
          <button type="button" disabled={loading} onClick={() => void loadMore()}>
            {loading && <Spinner />} Show older entries
          </button>
        </div>
      )}
    </>
  );
}
