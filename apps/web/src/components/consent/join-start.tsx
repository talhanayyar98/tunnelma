'use client';

import type { JoinInfo } from '@tunnelma/shared';
import { PersonalCodeInput, PersonalLoginResponse } from '@tunnelma/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { saveParticipant } from '../../lib/participant';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { PublicPage } from '../ui/site-header';
import { Spinner } from '../ui/spinner';
import { JOIN_STEPS, Stepper } from '../ui/stepper';
import { ConsentDecision } from './consent-form';
import { JoinForm } from './join-form';

export type JoinMode = 'study' | 'personal';

type View =
  | { kind: 'code'; mode: JoinMode }
  | { kind: 'consent'; info: JoinInfo; personalCode: string; updated: boolean };

/**
 * The start of taking part: the study code for newcomers, or a personal code for coming back
 * (and for codes handed out in advance, which give consent here). A personal code never goes
 * into the address, so it stays out of the browser history.
 */
export function JoinStart({ initial }: { initial: JoinMode }): ReactNode {
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: 'code', mode: initial });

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
      token: res.token,
      personalCode,
    });
    router.push(`/study/${res.studySlug}`);
  };

  if (view.kind === 'consent') {
    return (
      <PublicPage>
        <Stepper steps={JOIN_STEPS} current={1} />
        <ConsentDecision
          key={view.info.consent.version}
          info={view.info}
          eyebrow="Study · personal code"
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
      <Stepper steps={JOIN_STEPS} current={0} />
      <div className="card join-card">
        <span className="icon-badge" data-size="large">
          <Icon name="key" size={26} />
        </span>
        <h1>{personal ? 'Continue with your personal code' : 'Join a study'}</h1>
        <p className="lead">
          {personal
            ? 'Enter the personal code you got when you joined, or from the research team.'
            : 'Enter the code your teacher or the research team gave you. You will not be asked for your name or email.'}
        </p>
        {personal ? (
          <PersonalCodeForm
            onSubmit={(code) => login(code, false)}
            key="personal" // a fresh form when switching back and forth
          />
        ) : (
          <JoinForm key="study" />
        )}
        <p className="join-switch">
          {personal ? 'New to the study?' : 'Coming back, or got a personal code?'}{' '}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setView({ kind: 'code', mode: personal ? 'study' : 'personal' });
            }}
          >
            {personal ? 'Enter a study code' : 'I have a personal code'}
          </button>
        </p>
      </div>
    </PublicPage>
  );
}

function PersonalCodeForm({ onSubmit }: { onSubmit: (code: string) => Promise<void> }): ReactNode {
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
          setProblem(parsed.error.issues[0]?.message ?? 'This is not a personal code.');
          return;
        }
        setGoing(true);
        onSubmit(parsed.data).catch((error: unknown) => {
          setProblem(errorMessage(error));
          setGoing(false);
        });
      }}
    >
      <label htmlFor="personal-code">Personal code</label>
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
        Continue
        {!going && <Icon name="arrow-right" />}
      </button>
    </form>
  );
}
