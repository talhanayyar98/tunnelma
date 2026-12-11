'use client';

import { MeResponse } from '@tunnelma/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage } from '../../lib/api';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/spinner';

export function LoginForm(): ReactNode {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="stack login-form"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setProblem(null);
        api('/auth/login', { method: 'POST', body: { email, password }, schema: MeResponse }).then(
          () => {
            // Only paths inside the researcher pages, so the link can't send anyone elsewhere.
            router.replace(next?.startsWith('/researcher') ? next : '/researcher');
          },
          (error: unknown) => {
            setBusy(false);
            setProblem(errorMessage(error));
          },
        );
      }}
    >
      <label>
        Email
        <input
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
          }}
        />
      </label>
      <label>
        Password
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
        />
      </label>
      {problem && <Alert tone="error">{problem}</Alert>}
      <button type="submit" className="primary large block" disabled={busy}>
        {busy ? <Spinner /> : <Icon name="log-in" />}
        {busy ? 'Logging in…' : 'Log in'}
      </button>
    </form>
  );
}
