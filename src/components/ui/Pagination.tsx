import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';
import styles from './Pagination.module.css';

/** Previous / next pagination with a live "Page X of Y" status. */
export function Pagination({ page, pageSize, total, onChange, label = 'Pagination' }: { page: number; pageSize: number; total: number; onChange: (page: number) => void; label?: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label={label} className={styles.nav}>
      <Button variant="secondary" size="sm" icon={<ChevronLeft size={16} aria-hidden="true" />} aria-disabled={page <= 1 || undefined} onClick={() => onChange(page - 1)}>
        Previous
      </Button>
      <p className={styles.status} aria-live="polite">
        Page {page} of {pages}
      </p>
      <Button variant="secondary" size="sm" aria-disabled={page >= pages || undefined} onClick={() => onChange(page + 1)}>
        Next <ChevronRight size={16} aria-hidden="true" />
      </Button>
    </nav>
  );
}
