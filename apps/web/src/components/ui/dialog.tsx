'use client';

import { useEffect, useId, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';

import { useT } from '../../i18n/context';
import { Icon } from './icons';
import type { IconName } from './icons';
import { Spinner } from './spinner';

type BadgeTone = 'info' | 'accent' | 'ok' | 'bad';

interface DialogProps {
  open: boolean;
  title: string;
  icon?: IconName;
  tone?: BadgeTone;
  size?: 'wide';
  /** alertdialog for questions that need an answer, such as "Finish the session?". */
  role?: 'dialog' | 'alertdialog';
  /** Esc, a click on the backdrop and the close button call this, except while `busy`. */
  onClose: () => void;
  busy?: boolean;
  /** Gets the focus when the dialog opens; otherwise the browser picks the first control. */
  initialFocus?: RefObject<HTMLElement | null>;
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * A modal dialog on the native <dialog> element, so the browser traps the focus, makes the page
 * behind it inert and puts it above everything else. It is only in the page while `open`.
 */
export function Dialog(props: DialogProps): ReactNode {
  return props.open ? <OpenDialog {...props} /> : null;
}

function OpenDialog({
  title,
  icon,
  tone = 'info',
  size,
  role,
  onClose,
  busy = false,
  initialFocus,
  actions,
  children,
}: DialogProps): ReactNode {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const latest = useRef({ onClose, busy });
  useEffect(() => {
    latest.current = { onClose, busy };
  });
  // Set when this component closes the dialog itself, so only other closes count as "close".
  const closing = useRef(false);
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    initialFocus?.current?.focus();
    return () => {
      closing.current = true;
      dialog.close();
    };
  }, [initialFocus]);

  const close = (): void => {
    if (!latest.current.busy) latest.current.onClose();
  };

  return (
    <dialog
      ref={ref}
      className="dialog"
      data-size={size}
      role={role}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Esc: let the caller decide, so the dialog and its state never disagree.
        event.preventDefault();
        close();
      }}
      onClose={() => {
        // The browser can close a dialog on its own (a second Esc in a row, for example).
        if (closing.current) closing.current = false;
        else latest.current.onClose();
      }}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // The body fills the dialog, so only the backdrop has the dialog itself as target.
        if (pressedBackdrop.current && event.target === event.currentTarget) close();
      }}
    >
      <div className="dialog-body">
        <header className="dialog-head">
          {icon && (
            <span className="icon-badge" data-tone={tone}>
              <Icon name={icon} size={22} />
            </span>
          )}
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="ghost icon-only close"
            aria-label={t.common.close}
            disabled={busy}
            onClick={close}
          >
            <Icon name="x" />
          </button>
        </header>
        <div className="dialog-content">{children}</div>
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </dialog>
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  icon?: IconName;
  tone?: BadgeTone;
  confirmLabel: string;
  /** Shown on the confirm button while `busy`. */
  busyLabel?: string;
  cancelLabel?: string;
  /** The confirm button's look: danger for actions that lose something. */
  kind?: 'primary' | 'accent' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}

/** Asks before something that can't be taken back. The safe choice has the focus. */
export function ConfirmDialog({
  open,
  title,
  icon = 'alert',
  tone = 'accent',
  confirmLabel,
  busyLabel,
  cancelLabel,
  kind = 'primary',
  busy = false,
  onConfirm,
  onCancel,
  children,
}: ConfirmProps): ReactNode {
  const t = useT();
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      role="alertdialog"
      title={title}
      icon={icon}
      tone={tone}
      busy={busy}
      initialFocus={cancel}
      onClose={onCancel}
      actions={
        <>
          <button ref={cancel} type="button" disabled={busy} onClick={onCancel}>
            {cancelLabel ?? t.common.cancel}
          </button>
          <button type="button" className={kind} disabled={busy} onClick={onConfirm}>
            {busy && <Spinner />}
            {busy && busyLabel ? busyLabel : confirmLabel}
          </button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
