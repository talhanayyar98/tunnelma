'use client';

import type { JoinInfo, StudyLanguage } from '@tunnelma/shared';
import { PersonalCodeInput, PersonalLoginResponse } from '@tunnelma/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { LanguageProvider, useDocumentTitle, useT } from '../../i18n/context';
import { errorText } from '../../i18n/language';
import { api } from '../../lib/api';
import { saveParticipant } from '../../lib/participant';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { PublicPage } from '../ui/site-header';
import { Spinner } from '../ui/spinner';
import { JoinStepper } from '../ui/stepper';
import { ConsentDecision } from './consent-form';
import { JoinForm } from './join-form';

export type JoinMode = 'study' | 'personal';

type View =
  | { kind: 'code'; mode: JoinMode }
  | { kind: 'consent'; info: JoinInfo; personalCode: string; updated: boolean };

/**
 * The start of taking part: the study code for newcomers, or a personal code for coming back
 * (and for codes handed out in advance, which give consent here). A personal code never goes
 * into the address, so it stays out of the browser history. `language`: the browser's, until a
 * study is known.
 */
export function JoinStart({
  initial,
  language,
}: {
  initial: JoinMode;
  language: StudyLanguage;
}): ReactNode {
  const [view, setView] = useState<View>({ kind: 'code', mode: initial });
  return (
    <LanguageProvider language={view.kind === 'consent' ? view.info.language : language}>
      <JoinView view={view} setView={setView} />
    </LanguageProvider>
  );
}

function JoinView({ view, setView }: { view: View; setView: (view: View) => void }): ReactNode {
  const t = useT();
  useDocumentTitle(view.kind === 'consent' ? 'consent' : 'join');
  const router = useRouter();
  /** Logs in with a personal code: goes on to the study, or asks for consent first. */
  const login = async (personalCode: string, updated: boolean): Promise<void> => {
    const res = await api('/participants/login', {
      method: 'POST',
      body: { personalCode },
      schema: PersonalLoginResponse,
    });
    if (res.status === 'consent_needed') {
      setView({ kind: 'consent', info: res.join, personalCode, updated });
      return;
    }
    saveParticipant({
      studyId: res.studyId,
      studySlug: res.studySlug,
      participantId: res.participantId,
      code: res.code,
      language: res.language,
      token: res.token,
      personalCode,
    });
    router.push(`/study/${res.studySlug}`);
  };

  if (view.kind === 'consent') {
    return (
      <PublicPage>
        <JoinStepper current={1} />
        <ConsentDecision
          key={view.info.consent.version}
          info={view.info}
          eyebrow={t.join.personalEyebrow}
          request={{ personalCode: view.personalCode }}
          updated={view.updated}
          onConsentChanged={() => {
            void login(view.personalCode, true).catch(() => {
              setView({ kind: 'code', mode: 'personal' });
            });
          }}
        />
      </PublicPage>
    );
  }

  const personal = view.mode === 'personal';
  return (
    <PublicPage size="narrow">
      <JoinStepper current={0} />
      <div className="card join-card">
        <span className="icon-badge" data-size="large">
          <Icon name="key" size={26} />
        </span>
        <h1>{personal ? t.join.personalTitle : t.join.studyTitle}</h1>
        <p className="lead">{personal ? t.join.personalLead : t.join.studyLead}</p>
        {personal ? (
          <PersonalCodeForm
            onSubmit={(code) => login(code, false)}
            key="personal" // a fresh form when switching back and forth
          />
        ) : (
          <JoinForm key="study" />
        )}
        <p className="join-switch">
          {personal ? t.join.newHere : t.join.comingBack}{' '}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setView({ kind: 'code', mode: personal ? 'study' : 'personal' });
            }}
          >
            {personal ? t.join.enterStudyCode : t.join.havePersonalCode}
          </button>
        </p>
      </div>
    </PublicPage>
  );
}

function PersonalCodeForm({ onSubmit }: { onSubmit: (code: string) => Promise<void> }): ReactNode {
  const t = useT();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [going, setGoing] = useState(false);

  return (
    <form
      className="join-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = PersonalCodeInput.safeParse(code);
        if (!parsed.success) {
          setProblem(t.join.personalCodeInvalid);
          return;
        }
        setGoing(true);
        onSubmit(parsed.data).catch((error: unknown) => {
          setProblem(errorText(error, t));
          setGoing(false);
        });
      }}
    >
      <label htmlFor="personal-code">{t.join.personalCode}</label>
      <input
        id="personal-code"
        name="personal-code"
        className="code-input"
        placeholder="K7MP-4QXT"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={16}
        // Typing the code is the only thing to do on this page.
        autoFocus
        value={code}
        aria-invalid={problem !== null}
        aria-describedby={problem ? 'personal-problem' : undefined}
        onChange={(event) => {
          setCode(event.target.value);
          setProblem(null);
        }}
      />
      {problem && (
        <Alert tone="error" id="personal-problem">
          {problem}
        </Alert>
      )}
      <button type="submit" className="primary large block" disabled={going}>
        {going && <Spinner />}
        {t.common.continue}
        {!going && <Icon name="arrow-right" />}
      </button>
    </form>
  );
}
