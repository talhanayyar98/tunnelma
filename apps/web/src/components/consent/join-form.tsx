'use client';

import { JoinCode } from '@tunnelma/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/spinner';

/** Asks for the six-character study code. */
export function JoinForm(): ReactNode {
  const t = useT();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [going, setGoing] = useState(false);

  return (
    <form
      className="join-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const normalized = code.replace(/\s+/g, '').toUpperCase();
        if (!JoinCode.safeParse(normalized).success) {
          setProblem(t.join.studyCodeInvalid);
          return;
        }
        setGoing(true);
        router.push(`/join/${normalized}`);
      }}
    >
      <label htmlFor="join-code">{t.join.studyCode}</label>
      <input
        id="join-code"
        name="code"
        className="code-input"
        placeholder="K7QM2X"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={12}
        // Typing the code is the only thing to do on this page.
        autoFocus
        value={code}
        aria-invalid={problem !== null}
        aria-describedby={problem ? 'join-problem' : undefined}
        onChange={(event) => {
          setCode(event.target.value);
          setProblem(null);
        }}
      />
      {problem && (
        <Alert tone="error" id="join-problem">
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
