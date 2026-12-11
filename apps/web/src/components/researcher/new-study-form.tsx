'use client';

import type { StudyMode } from '@tunnelma/shared';
import { DEFAULT_CONSENT_TEXT, StudyResponse } from '@tunnelma/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';

/** The essentials; everything else is set on the study's page afterwards. */
export function NewStudyForm(): ReactNode {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<StudyMode>('course');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <h1>New study</h1>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          api('/studies', {
            method: 'POST',
            body: { title, mode, consentText: DEFAULT_CONSENT_TEXT },
            schema: StudyResponse,
          }).then(
            ({ study }) => {
              router.push(`/researcher/studies/${study.id}`);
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
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
          />
        </label>
        <fieldset>
          <legend>Mode</legend>
          <label className="check">
            <input
              type="radio"
              name="mode"
              checked={mode === 'course'}
              onChange={() => {
                setMode('course');
              }}
            />
            <span>
              <strong>Course</strong>: coding events and self-reports only. No camera or mouse
              signals, ever.
            </span>
          </label>
          <label className="check">
            <input
              type="radio"
              name="mode"
              checked={mode === 'lab'}
              onChange={() => {
                setMode('lab');
              }}
            />
            <span>
              <strong>Lab</strong>: can also record webcam and mouse features, where participants
              agree (from Phase 4).
            </span>
          </label>
        </fieldset>
        <p className="muted">
          The study starts as a draft with a template consent text, the default check-ins and no
          tasks. Change them on the next page, then open the study.
        </p>
        {problem && <p role="alert">{problem}</p>}
        <button type="submit" className="primary" disabled={busy}>
          Create the study
        </button>
      </form>
    </>
  );
}
