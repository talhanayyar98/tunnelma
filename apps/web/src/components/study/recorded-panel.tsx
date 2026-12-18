'use client';

import type { LlmProviderId } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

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
        <span className="collapse-narrow">What’s being recorded</span>
      </button>
      <Dialog
        open={open}
        title="What’s being recorded"
        icon="shield"
        size="wide"
        onClose={close}
        actions={
          <button type="button" className="primary" onClick={close}>
            Got it
          </button>
        }
      >
        <p>
          You take part as <strong>{participantCode}</strong>. Nothing here is linked to your name.
        </p>
        <Disclosure group={group} generatedHints={generatedHints} />
        <p className="withdraw-line">
          You can stop at any time.{' '}
          <button
            type="button"
            className="link-button small danger-text"
            onClick={() => {
              close();
              setWithdrawing(true);
            }}
          >
            <Icon name="log-out" size={14} /> Withdraw from the study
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
