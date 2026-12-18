'use client';

import type { JoinInfo, JoinRequest } from '@tunnelma/shared';
import { JoinInfo as JoinInfoSchema, JoinResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { downloadText } from '../../lib/download';
import { loadParticipant, saveParticipant, studyPath } from '../../lib/participant';
import { Disclosure } from '../disclosure';
import { Markdown } from '../markdown';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Loading, Spinner } from '../ui/spinner';
import { StateCard } from '../ui/state-card';
import { PersonalCodeCard } from './personal-code-card';

const SIGNAL_TEXT: Record<'mouse' | 'face', string> = {
  mouse: 'I agree that features of my mouse movements (not the movements themselves) are recorded.',
  face: 'I agree that features computed from my webcam image are recorded. The video itself never leaves this computer.',
};

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; reason: 'unknown' | 'personal' | 'other' }
  | { kind: 'ready'; info: JoinInfo };

/** The consent screen of the study with this join code. */
export function ConsentForm({ code }: { code: string }): ReactNode {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    api(`/join/${encodeURIComponent(code)}`, { schema: JoinInfoSchema, signal: abort.signal }).then(
      (info) => {
        setLoad({ kind: 'ready', info });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        const reason =
          error instanceof ApiRequestError && error.status === 404
            ? 'unknown'
            : error instanceof ApiRequestError && error.code === 'personal_code_needed'
              ? 'personal'
              : 'other';
        setLoad({ kind: 'error', message: errorMessage(error), reason });
      },
    );
    return () => {
      abort.abort();
    };
  }, [code, reloads]);

  if (load.kind === 'loading') return <Loading>Loading the study…</Loading>;
  if (load.kind === 'error') {
    if (load.reason === 'personal') {
      return (
        <StateCard
          icon="key"
          tone="accent"
          title="This study uses personal codes"
          actions={
            <Link className="button primary" href="/join?with=personal">
              Enter your personal code <Icon name="arrow-right" />
            </Link>
          }
        >
          <p>Everyone taking part got a personal code from the research team. Join with that.</p>
        </StateCard>
      );
    }
    return (
      <StateCard
        icon={load.reason === 'unknown' ? 'key' : 'alert'}
        tone="bad"
        title={load.reason === 'unknown' ? 'No study with this code' : 'Something went wrong'}
        actions={
          <Link className="button primary" href="/join">
            <Icon name="arrow-left" /> Enter another code
          </Link>
        }
      >
        <p role="alert">
          {load.reason === 'unknown'
            ? `No open study has the code ${code}. Check the code with your teacher; the study may also have closed.`
            : load.message}
        </p>
      </StateCard>
    );
  }
  return (
    <ConsentDecision
      key={load.info.consent.version}
      info={load.info}
      eyebrow={`Study · code ${code}`}
      request={{ joinCode: code }}
      updated={reloads > 0}
      onConsentChanged={() => {
        setReloads((n) => n + 1);
      }}
    />
  );
}

/**
 * Deciding to take part: plain-language text, nothing ticked in advance, a copy to keep, and a
 * choice for each optional signal the study offers. Joining with the study code then shows the
 * personal code once; joining with a personal code goes straight on.
 */
export function ConsentDecision({
  info,
  eyebrow,
  request,
  updated = false,
  onConsentChanged,
}: {
  info: JoinInfo;
  eyebrow: string;
  request: { joinCode: string } | { personalCode: string };
  /** The text was loaded again because it changed while being read. */
  updated?: boolean;
  /** The text changed while it was being read: load it again. */
  onConsentChanged: () => void;
}): ReactNode {
  const router = useRouter();
  const [joinedBefore] = useState(() => loadParticipant(info.studyId));
  const [agreed, setAgreed] = useState(false);
  const [choices, setChoices] = useState<Partial<Record<'mouse' | 'face', boolean>>>(() =>
    Object.fromEntries(info.signals.map((s) => [s, false])),
  );
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  const join = async (): Promise<void> => {
    setSubmitting(true);
    setProblem(null);
    try {
      const body: JoinRequest = { ...request, consentVersion: info.consent.version, choices };
      const res = await api('/participants', { method: 'POST', body, schema: JoinResponse });
      saveParticipant({
        studyId: res.studyId,
        studySlug: res.studySlug,
        participantId: res.participantId,
        code: res.code,
        token: res.token,
        personalCode: res.personalCode ?? ('personalCode' in request ? request.personalCode : null),
      });
      if (res.personalCode) setNewCode(res.personalCode);
      else router.push(`/study/${res.studySlug}`);
    } catch (error) {
      setSubmitting(false);
      if (error instanceof ApiRequestError && error.code === 'consent_changed') {
        onConsentChanged();
        return;
      }
      setProblem(errorMessage(error));
    }
  };

  if (newCode) {
    return (
      <PersonalCodeCard
        title={info.title}
        personalCode={newCode}
        sessions={info.sessions}
        onContinue={() => {
          router.push(`/study/${info.studySlug}`);
        }}
      />
    );
  }

  const saveCopy = (): void => {
    downloadText(
      `consent-v${String(info.consent.version)}.md`,
      `# ${info.title}\n\nConsent text, version ${String(info.consent.version)}\n\n${info.consent.text}\n`,
      'text/markdown',
    );
  };

  return (
    <>
      <header className="consent-head">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{info.title}</h1>
        <p className="lead">Please read what taking part involves before you decide.</p>
      </header>
      {updated && (
        <Alert tone="warning" title="The consent text was updated">
          It changed while you were reading. Please read it again before joining.
        </Alert>
      )}
      {joinedBefore && (
        <Alert tone="info" title="Welcome back">
          You have already joined this study in this browser.{' '}
          <Link href={studyPath(joinedBefore)}>Continue where you left off</Link>.
        </Alert>
      )}
      <section className="card consent-text" aria-label="Consent text">
        <Markdown>{info.consent.text}</Markdown>
        <footer className="consent-meta">
          <span>Consent text version {info.consent.version}</span>
          <button type="button" className="link-button" onClick={saveCopy}>
            <Icon name="download" size={16} /> Save a copy
          </button>
        </footer>
      </section>
      <section className="consent-short" aria-labelledby="in-short">
        <h2 id="in-short">In short</h2>
        <Disclosure group={info.groupWork} generatedHints={info.generatedHints} />
      </section>
      <form
        className="card consent-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (agreed && !submitting) void join();
        }}
      >
        <h2>Your decision</h2>
        {info.signals.map((signal) => (
          <label key={signal} className="option">
            <input
              type="checkbox"
              checked={choices[signal] ?? false}
              onChange={(event) => {
                setChoices({ ...choices, [signal]: event.target.checked });
              }}
            />
            <span>
              {SIGNAL_TEXT[signal]} <em>(optional)</em>
            </span>
          </label>
        ))}
        <label className="option" data-required="true">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(event) => {
              setAgreed(event.target.checked);
            }}
          />
          <span>I have read the text above and agree to take part.</span>
        </label>
        {problem && <Alert tone="error">{problem}</Alert>}
        <button type="submit" className="primary large" disabled={!agreed || submitting}>
          {submitting && <Spinner />}
          {submitting ? 'Joining…' : 'Join the study'}
          {!submitting && <Icon name="arrow-right" />}
        </button>
      </form>
    </>
  );
}
