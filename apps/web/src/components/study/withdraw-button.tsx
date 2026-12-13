'use client';

import { GROUP_DISCLOSURE, WithdrawResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { Alert } from '../ui/alert';
import { ConfirmDialog } from '../ui/dialog';
import { Icon } from '../ui/icons';

/**
 * "Withdraw from the study", with a dialog that explains what happens and asks to confirm. After
 * the server has recorded the withdrawal, `onWithdrawn` clears this browser.
 */
export function WithdrawButton({
  token,
  className = 'link-button small danger-text',
  onWithdrawn,
}: {
  token: string;
  className?: string;
  onWithdrawn: () => void | Promise<void>;
}): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setOpen(true);
        }}
      >
        <Icon name="log-out" size={14} /> Withdraw from the study
      </button>
      <WithdrawDialog
        open={open}
        token={token}
        onCancel={() => {
          setOpen(false);
        }}
        onWithdrawn={onWithdrawn}
      />
    </>
  );
}

/**
 * The dialog that confirms withdrawing. Render it outside other dialogs and paragraphs: a dialog
 * inside another one closes both when it opens.
 */
export function WithdrawDialog({
  open,
  token,
  group = false,
  onCancel,
  onWithdrawn,
}: {
  open: boolean;
  token: string;
  /** Withdrawing during group work: the group's shared code stays. */
  group?: boolean;
  onCancel: () => void;
  onWithdrawn: () => void | Promise<void>;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const confirm = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await api('/participants/me/withdraw', { method: 'POST', token, schema: WithdrawResponse });
    } catch (error) {
      // Withdrawn already, such as from another tab: the outcome is the same.
      if (!(error instanceof ApiRequestError && error.status === 410)) {
        setProblem(errorMessage(error));
        setBusy(false);
        return;
      }
    }
    await onWithdrawn();
  };

  return (
    <ConfirmDialog
      open={open}
      title="Withdraw from the study?"
      icon="log-out"
      tone="bad"
      kind="danger"
      confirmLabel="Withdraw and delete my data"
      busyLabel="Withdrawing…"
      cancelLabel="Stay in the study"
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={() => {
        setProblem(null);
        onCancel();
      }}
    >
      <p>
        Everything recorded about you in this study, your work and your answers, will be deleted
        within 10 minutes, and you can’t take part again. This can’t be undone.
      </p>
      {group && <p>{GROUP_DISCLOSURE.withdrawal}</p>}
      <p>
        The research team keeps only your participant code and the time you withdrew, so they know
        you left. You don’t need to give a reason.
      </p>
      {problem && <Alert tone="error">{problem}</Alert>}
    </ConfirmDialog>
  );
}
