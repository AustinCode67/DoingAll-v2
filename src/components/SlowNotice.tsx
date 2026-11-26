import { useEffect, useState } from 'react';
import { isSlow, subscribeSlow } from '../lib/api';
import { Spinner } from './ui/Spinner';
import styles from './SlowNotice.module.css';

/** True while any API call has been running for more than 1.5 s. */
export function useSlow(): boolean {
  const [slow, setSlow] = useState(isSlow);
  useEffect(() => subscribeSlow(setSlow), []);
  return slow;
}

/** Small global notice instead of a blank screen when the database is waking up. */
export function SlowNotice() {
  const slow = useSlow();
  return (
    <div role="status" aria-live="polite" className={styles.wrap}>
      {slow ? (
        <p className={styles.notice}>
          <Spinner size={16} /> Waking up the database…
        </p>
      ) : null}
    </div>
  );
}
