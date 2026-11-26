import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import styles from './shared.module.css';

/**
 * Filters, search text and page live in the URL (?q=…&status=…&page=2), so a filtered list can
 * be bookmarked, shared and survives the Back button. Changing any filter returns to page 1.
 */
export function useUrlParams() {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  return {
    get: (name: string) => params.get(name) ?? '',
    page: Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1),
    set: (patch: Record<string, string | null>) => {
      // A delayed update (the search box waits 300 ms after typing) must not drag the user back
      // if they have already clicked a link to another page: "?q=…" would replace that navigation.
      if (window.location.pathname !== pathname) return;
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [name, value] of Object.entries(patch)) {
            if (value === null || value === '') next.delete(name);
            else next.set(name, value);
          }
          if (!('page' in patch)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
  };
}

/** Search box that updates the URL (and so the server query) 300 ms after the user stops typing. */
export function SearchField({ id, label, value, onSearch }: { id: string; label: string; value: string; onSearch: (text: string) => void }) {
  const [text, setText] = useState(value);
  // When the URL changes by other means (Back button, "clear"), show it. Adjusting state while
  // rendering is React's recommended way to follow a prop without an extra effect render.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onSearch(text), 300);
    return () => clearTimeout(timer);
  }, [text, value, onSearch]);
  return (
    <div className={styles.grow}>
      <Field id={id} label={label} required>
        {(props) => <Input {...props} type="search" value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
    </div>
  );
}

/** A row of toggle buttons (with counts) for filtering by one value. The pressed state is announced. */
export function FilterChips({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string; count?: number }[]; onChange: (value: string) => void }) {
  return (
    <div role="group" aria-label={label} className={styles.chips}>
      {options.map((option) => (
        <Button key={option.value} size="sm" variant={option.value === value ? 'primary' : 'secondary'} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
          {option.count === undefined ? '' : ` (${option.count})`}
        </Button>
      ))}
    </div>
  );
}
