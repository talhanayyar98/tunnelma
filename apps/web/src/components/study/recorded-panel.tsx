'use client';

import type { LlmProviderId } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { Disclosure } from '../disclosure';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icons';
import { WithdrawDialog } from './withdraw-button';

/**
 * The "What's being recorded" button and the dialog it opens, with the way to withdraw. Withdrawing
 * closes this dialog and opens its own: opened inside this one, it closed both.
 */
export function RecordedPanel({
  participantCode,
  token,
  group = false,
  generatedHints = null,
  onWithdrawn,
}: {
  participantCode: string;
  token: string;
  /** A group session: the list adds what groups record. */
  group?: boolean;
  /** The condition gives generated hints: the provider that writes them. */
  generatedHints?: LlmProviderId | null;
  onWithdrawn: () => Promise<void>;
}): ReactNode {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const close = (): void => {
    setOpen(false);
  };
  return (
    <>
      <button
        type="button"
        className="ghost small"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Icon name="shield" size={16} />
        <span className="collapse-narrow">{t.recorded.button}</span>
      </button>
      <Dialog
        open={open}
        title={t.recorded.button}
        icon="shield"
        size="wide"
        onClose={close}
        actions={
          <button type="button" className="primary" onClick={close}>
            {t.recorded.gotIt}
          </button>
        }
      >
        <p>
          {t.recorded.takePartAs} <strong>{participantCode}</strong>. {t.recorded.notLinked}
        </p>
        <Disclosure group={group} generatedHints={generatedHints} />
        <p className="withdraw-line">
          {t.recorded.stopAnyTime}{' '}
          <button
            type="button"
            className="link-button small danger-text"
            onClick={() => {
              close();
              setWithdrawing(true);
            }}
          >
            <Icon name="log-out" size={14} /> {t.withdraw.button}
          </button>
        </p>
      </Dialog>
      <WithdrawDialog
        open={withdrawing}
        token={token}
        group={group}
        onCancel={() => {
          setWithdrawing(false);
        }}
        onWithdrawn={onWithdrawn}
      />
    </>
  );
}
