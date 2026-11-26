import { useId, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { ErrorSummary, type FormError } from './ErrorSummary';
import styles from './FormDialog.module.css';

/**
 * State for a dialog that edits one item. Every `show()` bumps `id`; use it as the dialog's
 * `key` so the form inside starts fresh each time, while the closed dialog stays mounted long
 * enough for focus to return to the button that opened it.
 */
export function useDialogState<T = null>() {
  const [state, setState] = useState<{ open: boolean; id: number; item: T | null }>({ open: false, id: 0, item: null });
  return {
    open: state.open,
    id: state.id,
    item: state.item,
    show: (item: T | null = null) => setState((s) => ({ open: true, id: s.id + 1, item })),
    hide: () => setState((s) => ({ ...s, open: false })),
  };
}

/** A dialog around a form: error summary at the top, Cancel and a submit button that shows progress. */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  submitLabel = 'Save',
  busyLabel = 'Saving…',
  busy = false,
  errors,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  submitLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  errors: FormError[];
  onSubmit: () => void;
  children: ReactNode;
}) {
  const formId = useId();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy} loadingText={busyLabel}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSubmit();
        }}
      >
        <ErrorSummary errors={errors} />
        {children}
      </form>
    </Dialog>
  );
}
