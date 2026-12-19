'use client';

import { DISCLOSURE, WithdrawResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { useLanguage, useT } from '../../i18n/context';
import { errorText } from '../../i18n/language';
import { api, ApiRequestError } from '../../lib/api';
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
  const t = useT();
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
        <Icon name="log-out" size={14} /> {t.withdraw.button}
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
  const t = useT();
  const language = useLanguage();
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
        setProblem(errorText(error, t));
        setBusy(false);
        return;
      }
    }
    await onWithdrawn();
  };

  return (
    <ConfirmDialog
      open={open}
      title={t.withdraw.title}
      icon="log-out"
      tone="bad"
      kind="danger"
      confirmLabel={t.withdraw.confirm}
      busyLabel={t.withdraw.busy}
      cancelLabel={t.withdraw.stay}
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={() => {
        setProblem(null);
        onCancel();
      }}
    >
      <p>{t.withdraw.deleted}</p>
      {group && <p>{DISCLOSURE[language].group.withdrawal}</p>}
      <p>{t.withdraw.kept}</p>
      {problem && <Alert tone="error">{problem}</Alert>}
    </ConfirmDialog>
  );
}
