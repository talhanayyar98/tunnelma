'use client';

import type { Researcher, ResearcherRole } from '@tunnelma/shared';
import { ResearcherAccountResponse, ResearcherListResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../lib/api';
import { readableDateTime } from '../../lib/dates';
import { useApi } from '../../lib/use-api';
import { Alert } from '../ui/alert';
import { CopyButton } from '../ui/copy-button';
import { ConfirmDialog } from '../ui/dialog';
import { Icon } from '../ui/icons';
import { Loading, Spinner } from '../ui/spinner';
import { useToast } from '../ui/toast';
import { ROLE_LABEL, ROLE_TEXT, useResearcher } from './shell';
import { Section } from './study/form-parts';

const ROLES: ResearcherRole[] = ['viewer', 'researcher', 'admin'];

/** A one-time password just made, to hand over. */
interface Issued {
  researcher: Researcher;
  password: string;
  isNew: boolean;
}

/** A change waiting for the admin to confirm it. */
interface Asking {
  kind: 'reset' | 'disable' | 'enable';
  researcher: Researcher;
}

/** Every account: making them, roles, password resets and deactivation. Admins only. */
export function AccountsPanel(): ReactNode {
  const me = useResearcher();
  const toast = useToast();
  const accounts = useApi('/researchers', ResearcherListResponse);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);

  const update = async (
    researcher: Researcher,
    change: { role?: ResearcherRole; disabled?: boolean; resetPassword?: true },
    done: string,
  ): Promise<void> => {
    setBusy(true);
    try {
      const res = await api(`/researchers/${researcher.id}`, {
        method: 'PATCH',
        body: change,
        schema: ResearcherAccountResponse,
      });
      if (res.oneTimePassword) {
        setIssued({ researcher: res.researcher, password: res.oneTimePassword, isNew: false });
      }
      toast(done, 'success');
      accounts.reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };

  if (me.role !== 'admin') return <Alert tone="error">Only admins can manage accounts.</Alert>;

  return (
    <>
      <div className="title-row">
        <h1>Accounts</h1>
        <p className="lead">
          Who can log in, and what each may do. Every change is in the activity log. Only admins see
          this page.
        </p>
      </div>

      {issued && (
        <OneTimePassword
          issued={issued}
          onDone={() => {
            setIssued(null);
          }}
        />
      )}

      <NewAccount
        onMade={(researcher, password) => {
          setIssued({ researcher, password, isNew: true });
          accounts.reload();
        }}
      />

      <section className="card section" aria-labelledby="accounts-title">
        <header className="card-head">
          <span className="icon-badge">
            <Icon name="users" size={20} />
          </span>
          <div>
            <h2 id="accounts-title">Accounts</h2>
            <p>
              Viewers look, researchers run studies and export, admins also manage accounts. You
              cannot change your own role or deactivate yourself.
            </p>
          </div>
        </header>
        <div className="section-body">
          {accounts.loading && <Loading />}
          {accounts.error !== undefined && (
            <Alert tone="error">{errorMessage(accounts.error)}</Alert>
          )}
          {accounts.data && (
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {accounts.data.researchers.map((r) => {
                    const self = r.id === me.id;
                    return (
                      <tr key={r.id}>
                        <td>
                          {r.name}
                          {self && <span className="tag">you</span>}
                        </td>
                        <td>{r.email}</td>
                        <td>
                          <select
                            aria-label={`Role of ${r.name}`}
                            value={r.role}
                            disabled={self || busy || r.disabledAt !== null}
                            onChange={(e) => {
                              const role = e.target.value as ResearcherRole;
                              void update(r, { role }, `${r.name} is now ${ROLE_LABEL[role]}`);
                            }}
                          >
                            {ROLES.map((role) => (
                              <option key={role} value={role}>
                                {ROLE_LABEL[role]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="muted">{statusOf(r)}</td>
                        <td className="muted">{readableDateTime(r.createdAt)}</td>
                        <td className="row-actions">
                          {!self && r.disabledAt === null && (
                            <>
                              <button
                                type="button"
                                className="ghost small"
                                onClick={() => {
                                  setAsking({ kind: 'reset', researcher: r });
                                }}
                              >
                                <Icon name="key" size={16} /> Reset password
                              </button>
                              <button
                                type="button"
                                className="ghost small danger-text"
                                onClick={() => {
                                  setAsking({ kind: 'disable', researcher: r });
                                }}
                              >
                                Deactivate
                              </button>
                            </>
                          )}
                          {!self && r.disabledAt !== null && (
                            <button
                              type="button"
                              className="ghost small"
                              onClick={() => {
                                setAsking({ kind: 'enable', researcher: r });
                              }}
                            >
                              Reactivate
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={asking?.kind === 'reset'}
        title={`Reset the password of ${asking?.researcher.name ?? ''}?`}
        icon="key"
        confirmLabel="Reset password"
        busyLabel="Resetting…"
        busy={busy}
        onConfirm={() => {
          if (asking) {
            void update(asking.researcher, { resetPassword: true }, 'Password reset');
          }
        }}
        onCancel={() => {
          setAsking(null);
        }}
      >
        <p>
          Their password stops working and they are logged out everywhere. You get a one-time
          password to give them; they choose their own when they log in with it.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking?.kind === 'disable'}
        title={`Deactivate ${asking?.researcher.name ?? ''}?`}
        icon="lock"
        kind="danger"
        confirmLabel="Deactivate"
        busyLabel="Deactivating…"
        busy={busy}
        onConfirm={() => {
          if (asking) {
            void update(
              asking.researcher,
              { disabled: true },
              `${asking.researcher.name} deactivated`,
            );
          }
        }}
        onCancel={() => {
          setAsking(null);
        }}
      >
        <p>
          They are logged out at once and cannot log in until an admin reactivates the account.
          Their studies, and the activity log entries about what they did, stay.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking?.kind === 'enable'}
        title={`Reactivate ${asking?.researcher.name ?? ''}?`}
        icon="user"
        confirmLabel="Reactivate"
        busyLabel="Reactivating…"
        busy={busy}
        onConfirm={() => {
          if (asking) {
            void update(
              asking.researcher,
              { disabled: false },
              `${asking.researcher.name} reactivated`,
            );
          }
        }}
        onCancel={() => {
          setAsking(null);
        }}
      >
        <p>
          They can log in again with their password, as{' '}
          {ROLE_LABEL[asking?.researcher.role ?? 'viewer']}.
        </p>
      </ConfirmDialog>
    </>
  );
}

function statusOf(r: Researcher): string {
  if (r.disabledAt) return `Deactivated ${readableDateTime(r.disabledAt)}`;
  if (r.mustChangePassword) return 'Has a one-time password';
  return 'Active';
}

/** The form for a new account, which gets a one-time password. */
function NewAccount({
  onMade,
}: {
  onMade: (researcher: Researcher, password: string) => void;
}): ReactNode {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ResearcherRole>('researcher');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const make = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await api('/researchers', {
        method: 'POST',
        body: { name, email, role },
        schema: ResearcherAccountResponse,
      });
      setName('');
      setEmail('');
      setRole('researcher');
      onMade(res.researcher, res.oneTimePassword ?? '');
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void make();
      }}
    >
      <Section
        icon="user"
        title="New account"
        hint="They get a one-time password from you and choose their own when they first log in."
      >
        <fieldset disabled={busy} className="section-body">
          <div className="row">
            <label>
              Name
              <input
                required
                maxLength={100}
                autoComplete="off"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </label>
            <label>
              Email
              <input
                type="email"
                required
                maxLength={254}
                autoComplete="off"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                }}
              />
            </label>
            <label>
              Role
              <select
                value={role}
                onChange={(e) => {
                  setRole(e.target.value as ResearcherRole);
                }}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="field-hint">{ROLE_TEXT[role]}</p>
          {problem && <Alert tone="error">{problem}</Alert>}
          <div className="actions">
            <button type="submit" className="primary">
              {busy ? <Spinner /> : <Icon name="plus" size={16} />} Create account
            </button>
          </div>
        </fieldset>
      </Section>
    </form>
  );
}

/** A one-time password, shown once, with how to hand it over. */
function OneTimePassword({ issued, onDone }: { issued: Issued; onDone: () => void }): ReactNode {
  const { researcher, password, isNew } = issued;
  return (
    <section className="card section" aria-labelledby="one-time-title">
      <header className="card-head">
        <span className="icon-badge" data-tone="ok">
          <Icon name="key" size={20} />
        </span>
        <div>
          <h2 id="one-time-title">One-time password for {researcher.name}</h2>
          <p>
            {isNew
              ? `The account for ${researcher.email} is ready.`
              : 'The old password no longer works.'}{' '}
            It is not shown again.
          </p>
        </div>
      </header>
      <div className="section-body">
        <p>
          <code className="personal-code" data-testid="one-time-password">
            {password}
          </code>
        </p>
        <p className="field-hint">
          Give it to them in person or by phone, not in an email to the same address. It works only
          until they choose their own password, which Tunnelma asks for when they log in.
        </p>
        <div className="actions">
          <CopyButton text={password} description="Copy the one-time password" />
          <button type="button" className="ghost" onClick={onDone}>
            Done
          </button>
        </div>
      </div>
    </section>
  );
}
