'use client';

import type { JoinInfo } from '@tunnelma/shared';
import { JoinInfo as JoinInfoSchema, JoinResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { loadParticipant, saveParticipant } from '../../lib/participant';
import { Disclosure } from '../disclosure';
import { Markdown } from '../markdown';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Loading, Spinner } from '../ui/spinner';
import { StateCard } from '../ui/state-card';

const SIGNAL_TEXT: Record<'mouse' | 'face', string> = {
  mouse: 'I agree that features of my mouse movements (not the movements themselves) are recorded.',
  face: 'I agree that features computed from my webcam image are recorded. The video itself never leaves this computer.',
};

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; unknownCode: boolean }
  | { kind: 'ready'; info: JoinInfo; joinedBefore: boolean };

/**
 * The consent screen: plain-language text, nothing ticked in advance, a copy to keep, and a
 * choice for each optional signal the study offers.
 */
export function ConsentForm({ code }: { code: string }): ReactNode {
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [agreed, setAgreed] = useState(false);
  const [choices, setChoices] = useState<Partial<Record<'mouse' | 'face', boolean>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    api(`/join/${encodeURIComponent(code)}`, { schema: JoinInfoSchema, signal: abort.signal }).then(
      (info) => {
        setLoad({ kind: 'ready', info, joinedBefore: loadParticipant(info.studyId) !== null });
        setChoices(Object.fromEntries(info.signals.map((s) => [s, false])));
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        const unknownCode = error instanceof ApiRequestError && error.status === 404;
        setLoad({ kind: 'error', message: errorMessage(error), unknownCode });
      },
    );
    return () => {
      abort.abort();
    };
  }, [code, reloads]);

  if (load.kind === 'loading') return <Loading>Loading the study…</Loading>;
  if (load.kind === 'error') {
    return (
      <StateCard
        icon={load.unknownCode ? 'key' : 'alert'}
        tone="bad"
        title={load.unknownCode ? 'No study with this code' : 'Something went wrong'}
        actions={
          <Link className="button primary" href="/join">
            <Icon name="arrow-left" /> Enter another code
          </Link>
        }
      >
        <p role="alert">
          {load.unknownCode
            ? `No open study has the code ${code}. Check the code with your teacher; the study may also have closed.`
            : load.message}
        </p>
      </StateCard>
    );
  }

  const { info } = load;

  const join = async (): Promise<void> => {
    setSubmitting(true);
    setProblem(null);
    try {
      const res = await api('/participants', {
        method: 'POST',
        body: { joinCode: code, consentVersion: info.consent.version, choices },
        schema: JoinResponse,
      });
      saveParticipant({
        studyId: res.studyId,
        participantId: res.participantId,
        code: res.code,
        token: res.token,
      });
      router.push(`/study/${res.studyId}`);
    } catch (error) {
      setSubmitting(false);
      if (error instanceof ApiRequestError && error.code === 'consent_changed') {
        setProblem('The consent text has just been updated. Please read it again before joining.');
        setAgreed(false);
        setReloads(reloads + 1);
        return;
      }
      setProblem(errorMessage(error));
    }
  };

  const saveCopy = (): void => {
    const blob = new Blob(
      [
        `# ${info.title}\n\nConsent text, version ${String(info.consent.version)}\n\n${info.consent.text}\n`,
      ],
      {
        type: 'text/markdown',
      },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `consent-v${String(info.consent.version)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <header className="consent-head">
        <p className="eyebrow">Study · code {code}</p>
        <h1>{info.title}</h1>
        <p className="lead">Please read what taking part involves before you decide.</p>
      </header>
      {load.joinedBefore && (
        <Alert tone="info" title="Welcome back">
          You have already joined this study in this browser.{' '}
          <Link href={`/study/${info.studyId}`}>Continue where you left off</Link>.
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
        <Disclosure />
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
