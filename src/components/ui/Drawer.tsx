import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './Button';
import styles from './Drawer.module.css';
import { useModalDialog } from './useModalDialog';

/**
 * Slide-in panel from the left for the mobile menu. Same modal behaviour as Dialog (inert
 * page, focus trap, Escape, focus returns to the menu button); a click on the dark area closes it.
 */
export function Drawer({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const { ref, wrapFocus } = useModalDialog(open, onClose);
  return (
    // The handlers only wrap Tab and close on a backdrop click; real controls inside stay the targets.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events
    <dialog
      ref={ref}
      className={styles.drawer}
      aria-label={label}
      onKeyDown={wrapFocus}
      onClick={(event) => {
        if (event.target === event.currentTarget) ref.current?.close();
      }}
    >
      <div className={styles.top}>
        <IconButton label="Close menu" icon={<X size={20} aria-hidden="true" />} onClick={() => ref.current?.close()} />
      </div>
      {open ? children : null}
    </dialog>
  );
}
