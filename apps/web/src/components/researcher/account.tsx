'use client';

import { MIN_PASSWORD_LENGTH } from '@tunnelma/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, problemText } from '../../lib/api';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/spinner';
import { ROLE_LABEL, useResearcher } from './shell';
import { Section } from './study/form-parts';

/** Who is logged in, and changing their own password. */
export function AccountPanel(): ReactNode {
  const researcher = useResearcher();
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [chosen, setChosen] = useState('');
  const [repeated, setRepeated] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  const change = async (): Promise<void> => {
    if (chosen !== repeated) {
      setProblem('The two new passwords are not the same.');
      return;
    }
    setBusy(true);
    setProblem(null);
    setChanged(false);
    try {
      await api('/auth/password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: chosen },
      });
      setCurrent('');
      setChosen('');
      setRepeated('');
      // A one-time password is replaced: on to the dashboard, which now opens.
      if (researcher.mustChangePassword) router.replace('/researcher');
      else setChanged(true);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="title-row">
        <h1>Your account</h1>
        <p className="lead">
          {researcher.name}, {researcher.email}. {ROLE_LABEL[researcher.role]}.
        </p>
      </div>
      {researcher.mustChangePassword && (
        <Alert tone="info" title="Choose your own password first">
          The password you were given works only until you choose your own. The rest of Tunnelma
          opens once you have.
        </Alert>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void change();
        }}
      >
        <Section
          icon="lock"
          title="Change your password"
          hint={`At least ${String(MIN_PASSWORD_LENGTH)} characters. A few unrelated words are long and easy to remember.`}
        >
          <fieldset disabled={busy} className="section-body">
            <label>
              {researcher.mustChangePassword ? 'The password you were given' : 'Current password'}
              <input
                type="password"
                autoComplete="current-password"
                required
                value={current}
                onChange={(e) => {
                  setCurrent(e.target.value);
                }}
              />
            </label>
            <div className="row">
              <label>
                New password
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  maxLength={200}
                  value={chosen}
                  onChange={(e) => {
                    setChosen(e.target.value);
                  }}
                />
              </label>
              <label>
                New password again
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  value={repeated}
                  onChange={(e) => {
                    setRepeated(e.target.value);
                  }}
                />
              </label>
            </div>
            {problem && <Alert tone="error">{problem}</Alert>}
            {changed && (
              <Alert tone="success">
                Password changed. Other browsers where you were logged in have been logged out.
              </Alert>
            )}
            <div className="actions">
              <button type="submit" className="primary">
                {busy ? <Spinner /> : <Icon name="lock" size={16} />} Change password
              </button>
            </div>
          </fieldset>
        </Section>
      </form>
    </>
  );
}
