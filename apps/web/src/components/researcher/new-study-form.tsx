'use client';

import type { StudyMode } from '@tunnelma/shared';
import { DEFAULT_CONSENT_TEXT, StudyResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { Spinner } from '../ui/spinner';

const MODES: { mode: StudyMode; icon: IconName; title: string; text: string }[] = [
  {
    mode: 'course',
    icon: 'book',
    title: 'Course',
    text: 'Coding events and self-reports only. No camera or mouse signals, ever.',
  },
  {
    mode: 'lab',
    icon: 'beaker',
    title: 'Lab',
    text: 'Can also record webcam and mouse features, where participants agree (from Phase 4).',
  },
];

/** The essentials; everything else is set on the study's page afterwards. */
export function NewStudyForm(): ReactNode {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<StudyMode>('course');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="new-study">
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/researcher">Studies</Link>
          </li>
          <li aria-current="page">New study</li>
        </ol>
      </nav>
      <div className="title-row">
        <h1>New study</h1>
        <p className="lead">Start with a title and a mode. You can change the rest afterwards.</p>
      </div>
      <form
        className="card stack"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setProblem(null);
          api('/studies', {
            method: 'POST',
            body: { title, mode, consentText: DEFAULT_CONSENT_TEXT },
            schema: StudyResponse,
          }).then(
            ({ study }) => {
              router.push(`/researcher/studies/${study.slug}`);
            },
            (error: unknown) => {
              setBusy(false);
              setProblem(errorMessage(error));
            },
          );
        }}
      >
        <label>
          Title
          <input
            required
            maxLength={200}
            placeholder="For example: Debugging in pairs, spring course"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
          />
        </label>
        <fieldset>
          <legend className="mode-legend">Mode</legend>
          <div className="choice-grid">
            {MODES.map((m) => (
              <label key={m.mode} className="choice">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === m.mode}
                  onChange={() => {
                    setMode(m.mode);
                  }}
                />
                <span className="icon-badge" data-tone={m.mode === 'lab' ? 'accent' : undefined}>
                  <Icon name={m.icon} size={20} />
                </span>
                <span className="text">
                  <strong>{m.title}</strong>
                  {m.text}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Alert tone="info">
          The study starts as a draft with a template consent text, the default check-ins and no
          tasks. Change them on the next page, then open the study.
        </Alert>
        {problem && <Alert tone="error">{problem}</Alert>}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? <Spinner /> : <Icon name="plus" />}
            Create the study
          </button>
          <Link className="button ghost" href="/researcher">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
