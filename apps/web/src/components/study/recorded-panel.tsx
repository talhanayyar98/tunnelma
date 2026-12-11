'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { Disclosure } from '../disclosure';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icons';

/** The "What's being recorded" button and the dialog it opens. */
export function RecordedPanel({ participantCode }: { participantCode: string }): ReactNode {
  const [open, setOpen] = useState(false);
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
        <Disclosure />
      </Dialog>
    </>
  );
}
