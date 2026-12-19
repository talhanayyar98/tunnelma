'use client';

import type { JoinInfo, JoinRequest, StudyLanguage } from '@tunnelma/shared';
import { JoinInfo as JoinInfoSchema, JoinResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { LanguageProvider, useDocumentTitle, useT } from '../../i18n/context';
import { errorText } from '../../i18n/language';
import { api, ApiRequestError } from '../../lib/api';
import { downloadText } from '../../lib/download';
import { useFramed } from '../../lib/framed';
import { loadParticipant, saveParticipant, studyPath } from '../../lib/participant';
import { Disclosure } from '../disclosure';
import { Markdown } from '../markdown';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { PublicPage } from '../ui/site-header';
import { Loading, Spinner } from '../ui/spinner';
import { StateCard } from '../ui/state-card';
import { JoinStepper } from '../ui/stepper';
import { PersonalCodeCard } from './personal-code-card';

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown; reason: 'unknown' | 'personal' | 'other' }
  | { kind: 'ready'; info: JoinInfo };

/**
 * The consent page of the study with this join code, in the study's language once it has loaded;
 * `language` is the browser's, for the moments before.
 */
export function ConsentForm({
  code,
  language,
}: {
  code: string;
  language: StudyLanguage;
}): ReactNode {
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
        setLoad({ kind: 'error', error, reason });
      },
    );
    return () => {
      abort.abort();
    };
  }, [code, reloads]);

  return (
    <LanguageProvider language={load.kind === 'ready' ? load.info.language : language}>
      <PublicPage>
        <JoinStepper current={1} />
        <ConsentLoad
          code={code}
          load={load}
          updated={reloads > 0}
          onConsentChanged={() => {
            setReloads((n) => n + 1);
          }}
        />
      </PublicPage>
    </LanguageProvider>
  );
}

function ConsentLoad({
  code,
  load,
  updated,
  onConsentChanged,
}: {
  code: string;
  load: Load;
  updated: boolean;
  onConsentChanged: () => void;
}): ReactNode {
  const t = useT();
  useDocumentTitle('consent');
  if (load.kind === 'loading') return <Loading>{t.consent.loading}</Loading>;
  if (load.kind === 'error') {
    if (load.reason === 'personal') {
      return (
        <StateCard
          icon="key"
          tone="accent"
          title={t.consent.personalTitle}
          actions={
            <Link className="button primary" href="/join?with=personal">
              {t.consent.enterPersonal} <Icon name="arrow-right" />
            </Link>
          }
        >
          <p>{t.consent.personalText}</p>
        </StateCard>
      );
    }
    return (
      <StateCard
        icon={load.reason === 'unknown' ? 'key' : 'alert'}
        tone="bad"
        title={load.reason === 'unknown' ? t.consent.unknownTitle : t.consent.problemTitle}
        actions={
          <Link className="button primary" href="/join">
            <Icon name="arrow-left" /> {t.consent.anotherCode}
          </Link>
        }
      >
        <p role="alert">
          {load.reason === 'unknown' ? t.consent.unknownText(code) : errorText(load.error, t)}
        </p>
      </StateCard>
    );
  }
  return (
    <ConsentDecision
      key={load.info.consent.version}
      info={load.info}
      eyebrow={t.consent.eyebrow(code)}
      request={{ joinCode: code }}
      updated={updated}
      onConsentChanged={onConsentChanged}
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
  const t = useT();
  const router = useRouter();
  const [joinedBefore] = useState(() => loadParticipant(info.studyId));
  const framed = useFramed();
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
        language: res.language,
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
      setProblem(errorText(error, t));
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
      t.consent.copyFile(info.title, info.consent.version, info.consent.text),
      'text/markdown',
    );
  };

  return (
    <>
      <header className="consent-head">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{info.title}</h1>
        <p className="lead">{t.consent.lead}</p>
      </header>
      {updated && (
        <Alert tone="warning" title={t.consent.updatedTitle}>
          {t.consent.updatedText}
        </Alert>
      )}
      {joinedBefore && (
        <Alert tone="info" title={t.consent.welcomeBackTitle}>
          {t.consent.welcomeBackText}{' '}
          <Link href={studyPath(joinedBefore)}>{t.consent.continueWhereLeft}</Link>.
        </Alert>
      )}
      <section className="card consent-text" aria-label={t.consent.textLabel}>
        <Markdown>{info.consent.text}</Markdown>
        <footer className="consent-meta">
          <span>{t.consent.version(info.consent.version)}</span>
          <button type="button" className="link-button" onClick={saveCopy}>
            <Icon name="download" size={16} /> {t.consent.saveCopy}
          </button>
        </footer>
      </section>
      <section className="consent-short" aria-labelledby="in-short">
        <h2 id="in-short">{t.consent.inShort}</h2>
        <Disclosure group={info.groupWork} generatedHints={info.generatedHints} />
      </section>
      {framed && info.signals.length > 0 ? (
        <Alert tone="info" title={t.ownTab.title}>
          {t.ownTab.join}{' '}
          <a href={window.location.href} target="_blank" rel="noopener noreferrer">
            {t.ownTab.open}
          </a>
        </Alert>
      ) : (
        <form
          className="card consent-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (agreed && !submitting) void join();
          }}
        >
          <h2>{t.consent.decision}</h2>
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
                {t.consent.signal[signal]} <em>{t.consent.optional}</em>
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
            <span>{t.consent.agree}</span>
          </label>
          {problem && <Alert tone="error">{problem}</Alert>}
          <button type="submit" className="primary large" disabled={!agreed || submitting}>
            {submitting && <Spinner />}
            {submitting ? t.consent.joining : t.consent.joinStudy}
            {!submitting && <Icon name="arrow-right" />}
          </button>
        </form>
      )}
    </>
  );
}
