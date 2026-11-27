import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cx } from '../../lib/cx';
import styles from './Button.module.css';
import { Spinner } from './Spinner';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface Look {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  /** Full width. */
  block?: boolean;
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, Look {
  /** Shows a spinner (and loadingText) immediately; the button keeps focus but ignores clicks. */
  loading?: boolean;
  loadingText?: string;
}

const classes = (variant: Variant, size: Size, block: boolean | undefined, className?: string) =>
  cx(styles.button, styles[variant], styles[size], block && styles.block, className);

export function Button({ variant = 'primary', size = 'md', icon, block, loading, loadingText, children, className, onClick, type = 'button', ...rest }: ButtonProps) {
  // aria-disabled (not disabled) while loading, so keyboard focus is not lost mid-request.
  const guard = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading || rest['aria-disabled'] === true) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button type={type} className={classes(variant, size, block, className)} onClick={guard} aria-disabled={loading || rest['aria-disabled'] || undefined} aria-busy={loading || undefined} {...rest}>
      {loading ? <Spinner size={16} /> : icon}
      <span>{loading && loadingText ? loadingText : children}</span>
    </button>
  );
}

export function ButtonLink({ variant = 'primary', size = 'md', icon, block, className, children, ...rest }: LinkProps & Look) {
  return (
    <Link className={classes(variant, size, block, className)} {...rest}>
      {icon}
      <span>{children}</span>
    </Link>
  );
}

/** A plain `<a href>` that looks like a button, for same-page anchors (`#section`) and external links. */
export function ButtonAnchor({ variant = 'primary', size = 'md', icon, block, className, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & Look) {
  return (
    <a className={classes(variant, size, block, className)} {...rest}>
      {icon}
      <span>{children}</span>
    </a>
  );
}

/** Icon-only button: the label is required and becomes the accessible name and tooltip. */
export function IconButton({ label, icon, className, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { label: string; icon: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx(styles.button, styles.ghost, styles.icon, className)} {...rest}>
      {icon}
    </button>
  );
}
