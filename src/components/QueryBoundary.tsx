import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { errorMessage } from '../lib/session';
import { Button } from './ui/Button';
import { SkeletonLines } from './ui/Display';
import styles from './QueryBoundary.module.css';

/** A failed load: says what happened and offers a retry (queries already retried once). */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className={styles.error}>
      <AlertCircle size={22} aria-hidden="true" />
      <div>
        <p className={styles.title}>This could not be loaded.</p>
        <p className={styles.message}>{errorMessage(error)}</p>
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Skeleton while the first load runs, an error with a retry button if it fails, otherwise the
 * content. While a refetch runs behind existing data (search, paging) the old data stays on
 * screen and the wrapper is marked busy.
 */
export function QueryBoundary<T>({ query, label, lines = 4, children }: { query: UseQueryResult<T>; label: string; lines?: number; children: (data: T) => ReactNode }) {
  if (query.isPending) return <SkeletonLines lines={lines} label={label} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <div aria-busy={query.isFetching || undefined}>{children(query.data)}</div>;
}
