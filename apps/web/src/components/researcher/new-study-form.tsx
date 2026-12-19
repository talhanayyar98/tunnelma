'use client';

import type { StudyMode } from '@tunnelma/shared';
import {
  defaultConsentText,
  LANGUAGE_NAMES,
  STUDY_LANGUAGES,
  StudyLanguage,
  StudyResponse,
} from '@tunnelma/shared';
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
    text: 'Can also record webcam and mouse features, for participants who agree to them.',
  },
];

/** The essentials; everything else is set on the study's page afterwards. */
export function NewStudyForm(): ReactNode {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<StudyMode>('course');
  const [language, setLanguage] = useState<StudyLanguage>('en');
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
            body: { title, mode, language, consentText: defaultConsentText(language) },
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
        <label>
          Language participants see
          <select
            value={language}
            onChange={(e) => {
              setLanguage(StudyLanguage.parse(e.target.value));
            }}
          >
            {STUDY_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
        <p className="field-hint">
          Every page participants see, and the texts written for them, such as why a hint appeared.
          It can’t change once the study opens. Your pages stay in English.
        </p>
        <Alert tone="info">
          The study starts as a draft with a template consent text and the default check-ins in that
          language, and no tasks. Change them on the next page, then open the study.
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
