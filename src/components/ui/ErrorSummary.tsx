import { useEffect, useId, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import styles from './ErrorSummary.module.css';

export interface FormError {
  /** id of the field the error belongs to, or null for a form-level error. */
  field: string | null;
  message: string;
}

/**
 * "There is a problem" box shown at the top of a form after a failed submit. It takes focus
 * (so screen readers announce it) and links each error to its field.
 */
/**
 * Focus moves to the summary each time a new `errors` array is set (i.e. after every failed
 * submit), so pass a fresh array per submit and keep it stable between renders.
 */
export function ErrorSummary({ errors, title = 'There is a problem', autoFocus = true }: { errors: FormError[]; title?: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (autoFocus && errors.length) ref.current?.focus();
  }, [errors, autoFocus]);
  if (!errors.length) return null;
  return (
    <div ref={ref} className={styles.summary} role="alert" tabIndex={-1} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.title}>
        <AlertCircle size={20} aria-hidden="true" /> {title}
      </h2>
      <ul className={styles.list}>
        {errors.map((e, i) => (
          <li key={`${e.field}-${i}`}>
            {e.field ? (
              <a
                href={`#${e.field}`}
                onClick={(event) => {
                  event.preventDefault();
                  document.getElementById(e.field!)?.focus();
                }}
              >
                {e.message}
              </a>
            ) : (
              e.message
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
