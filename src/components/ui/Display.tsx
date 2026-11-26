import type { ElementType, ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './Display.module.css';

/** A panel. Pass `as="section"` with a title for page regions. */
export function Card({ title, titleAs: Title = 'h2', actions, children, as: Tag = 'div', className }: { title?: ReactNode; titleAs?: 'h2' | 'h3'; actions?: ReactNode; children?: ReactNode; as?: ElementType; className?: string }) {
  return (
    <Tag className={cx(styles.card, className)}>
      {title || actions ? (
        <div className={styles.cardHeader}>
          {title ? <Title className={styles.cardTitle}>{title}</Title> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'violet';

/** Short status label. Colour is never the only signal: the text says the status. */
export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={cx(styles.badge, styles[tone])}>{children}</span>;
}

export function EmptyState({ icon, title, titleAs: Title = 'h3', children, action }: { icon?: ReactNode; title: string; titleAs?: 'h2' | 'h3'; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.empty}>
      {icon ? (
        <div className={styles.emptyIcon} aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <Title className={styles.emptyTitle}>{title}</Title>
      {children ? <div className={styles.emptyText}>{children}</div> : null}
      {action}
    </div>
  );
}

/** Loading placeholder. Hidden from screen readers; pair it with a visually hidden "Loading…" text. */
export function Skeleton({ width = '100%', height = 16, radius }: { width?: string | number; height?: number; radius?: number }) {
  return <span aria-hidden="true" className={styles.skeleton} style={{ width, height, borderRadius: radius }} />;
}

export function SkeletonLines({ lines = 3, label = 'Loading…' }: { lines?: number; label?: string }) {
  return (
    <div className={styles.lines} role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={i === lines - 1 ? '60%' : '100%'} />
      ))}
    </div>
  );
}
