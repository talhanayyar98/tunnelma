'use client';

import { JoinCode } from '@tunnelma/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

/** Asks for the six-character study code. */
export function JoinForm(): ReactNode {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="join-form"
      onSubmit={(event) => {
        event.preventDefault();
        const normalized = code.replace(/\s+/g, '').toUpperCase();
        if (!JoinCode.safeParse(normalized).success) {
          setProblem('A study code has six letters and digits, such as K7QM2X.');
          return;
        }
        router.push(`/join/${normalized}`);
      }}
    >
      <label htmlFor="join-code">Study code</label>
      <input
        id="join-code"
        name="code"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={12}
        value={code}
        aria-describedby={problem ? 'join-problem' : undefined}
        onChange={(event) => {
          setCode(event.target.value);
          setProblem(null);
        }}
      />
      {problem && (
        <p id="join-problem" role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className="primary">
        Continue
      </button>
    </form>
  );
}
