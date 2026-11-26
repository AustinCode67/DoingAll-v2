import type { ReactNode } from 'react';
import styles from './shared.module.css';

/** The page's single h1, an optional one-line description, and the page's main actions. */
export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.header}>
      <div>
        <title>{`${title} | DoingAll`}</title>
        <h1 className={styles.title}>{title}</h1>
        {description ? <p className={styles.sub}>{description}</p> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  );
}
