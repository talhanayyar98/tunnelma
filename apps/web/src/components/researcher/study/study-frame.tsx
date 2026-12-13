'use client';

import type { SessionRefParts, Study } from '@tunnelma/shared';
import { retentionEnd, RETENTION_WARNING_DAYS, sessionRef, StudyResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, use, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { errorMessage } from '../../../lib/api';
import { readableDateTime } from '../../../lib/dates';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { Icon } from '../../ui/icons';
import type { IconName } from '../../ui/icons';
import { Loading } from '../../ui/spinner';
import { useCanEdit } from '../shell';

interface StudyState {
  /** The study as last saved. */
  study: Study;
  /** Call with what the server returned after a change, so every tab shows it. */
  setStudy: (study: Study) => void;
}

const StudyContext = createContext<StudyState | null>(null);

/** The study whose pages these are. Only inside a study's tabs. */
export function useStudy(): StudyState {
  const state = use(StudyContext);
  if (!state) throw new Error('useStudy() is only available inside a study’s pages.');
  return state;
}

/** The page of one session of a study, such as /researcher/studies/intro-python/sessions/P001-1. */
export function sessionHref(study: Pick<Study, 'slug'>, session: SessionRefParts): string {
  return `/researcher/studies/${study.slug}/sessions/${sessionRef(session)}`;
}

/** The page of one group of a study, such as /researcher/studies/pairs/groups/G001. */
export function groupHref(study: Pick<Study, 'slug'>, code: string): string {
  return `/researcher/studies/${study.slug}/groups/${code}`;
}

/** The study's pages; later phases add more. */
const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: '', label: 'Setup', icon: 'edit' },
  { path: '/schedule', label: 'Schedule', icon: 'layers' },
  { path: '/conditions', label: 'Conditions', icon: 'beaker' },
  { path: '/questionnaires', label: 'Questionnaires', icon: 'list' },
  { path: '/participants', label: 'Participants', icon: 'key' },
  { path: '/sessions', label: 'Sessions', icon: 'user' },
  { path: '/groups', label: 'Groups', icon: 'users' },
  { path: '/quality', label: 'Data quality', icon: 'gauge' },
  { path: '/activity', label: 'Activity', icon: 'activity' },
];

/**
 * The heading and tabs of a study's pages, which share the study through useStudy().
 * `idOrSlug` is the study as the link names it: its slug, or its id in older links. Requests to
 * the API use the id; links use the slug.
 */
export function StudyFrame({
  idOrSlug,
  children,
}: {
  idOrSlug: string;
  children: ReactNode;
}): ReactNode {
  const { data, error } = useApi(`/studies/${idOrSlug}`, StudyResponse);
  const [saved, setSaved] = useState<Study | null>(null);
  const path = usePathname();
  const router = useRouter();
  const canEdit = useCanEdit();
  const study = saved ?? data?.study;

  // An older link by id, or a draft whose title (and so slug) just changed: show the slug.
  const slug = study?.slug;
  useEffect(() => {
    const prefix = `/researcher/studies/${idOrSlug}`;
    if (slug && slug !== idOrSlug && path.startsWith(prefix)) {
      router.replace(`/researcher/studies/${slug}${path.slice(prefix.length)}`);
    }
  }, [slug, idOrSlug, path, router]);

  if (error !== undefined) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!study) return <Loading>Loading the study…</Loading>;
  const base = `/researcher/studies/${study.slug}`;

  return (
    <StudyContext value={{ study, setStudy: setSaved }}>
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/researcher">Studies</Link>
          </li>
          <li aria-current="page">{study.title}</li>
        </ol>
      </nav>
      <div className="title-row">
        <h1>{study.title}</h1>
        <span className="pill" data-status={study.status}>
          {study.status}
        </span>
        {study.synthetic && <span className="tag">demo</span>}
        {canEdit && (
          <div className="actions">
            <a className="button" href={`/api/studies/${study.id}/export`} download>
              <Icon name="download" /> Download export (zip)
            </a>
          </div>
        )}
      </div>
      <RetentionNotice study={study} />
      <nav className="tabs" aria-label="Study pages">
        {TABS.map((tab) => {
          const href = base + tab.path;
          // A page inside a tab, such as one session, keeps its tab marked.
          const inside = tab.path !== '' && path.startsWith(`${href}/`);
          return (
            <Link
              key={tab.path}
              href={href}
              aria-current={path === href ? 'page' : inside ? 'true' : undefined}
            >
              <Icon name={tab.icon} size={16} /> {tab.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </StudyContext>
  );
}

/** When a closed study's participant data is deleted, or was. */
function RetentionNotice({ study }: { study: Study }): ReactNode {
  // Read once per page view: a notice that changes while the page is open helps no one.
  const [now] = useState(() => Date.now());
  if (study.dataDeletedAt) {
    return (
      <Alert tone="info">
        The participant data of this study was deleted on {readableDateTime(study.dataDeletedAt)},
        when its retention period ended. Its settings and activity log are kept; it can’t reopen.
      </Alert>
    );
  }
  const ends = retentionEnd(study);
  if (!ends || ends.getTime() - now > RETENTION_WARNING_DAYS * 24 * 3_600_000) return null;
  return (
    <Alert tone="warning">
      The participant data of this study will be deleted on {readableDateTime(ends.toISOString())},{' '}
      {study.retentionDays} days after it closed. Download the export before then if you need it, or
      reopen the study to keep the data.
    </Alert>
  );
}
