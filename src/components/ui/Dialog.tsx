import { useId, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton } from './Button';
import styles from './Dialog.module.css';
import { useModalDialog } from './useModalDialog';

/**
 * Modal dialog on the native <dialog> element: showModal() makes the rest of the page inert,
 * so keyboard focus stays inside (focus trap) and Escape closes it. Focus returns to the
 * element that opened it.
 */
export function Dialog({ open, onClose, title, description, children, footer }: { open: boolean; onClose: () => void; title: string; description?: string; children?: ReactNode; footer?: ReactNode }) {
  const { ref, wrapFocus } = useModalDialog(open, onClose);
  const titleId = useId();
  const descId = useId();

  return (
    // The keydown handler only wraps Tab; the dialog itself is not an interactive control.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <dialog ref={ref} className={styles.dialog} aria-labelledby={titleId} aria-describedby={description ? descId : undefined} onKeyDown={wrapFocus}>
      <div className={styles.header}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <IconButton label="Close dialog" icon={<X size={20} aria-hidden="true" />} onClick={() => ref.current?.close()} />
      </div>
      {description ? (
        <p id={descId} className={styles.description}>
          {description}
        </p>
      ) : null}
      {children ? <div className={styles.body}>{children}</div> : null}
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </dialog>
  );
}

/** "Are you sure?" dialog. onConfirm may be async; the confirm button shows progress. */
export function ConfirmDialog({ open, onCancel, onConfirm, title, message, confirmLabel = 'Confirm', danger = false }: { open: boolean; onCancel: () => void; onConfirm: () => void | Promise<void>; title: string; message: string; confirmLabel?: string; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title={title}
      description={message}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            loadingText="Working…"
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
