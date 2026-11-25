import { useEffect, useState } from 'react';
import type { HealthResponse } from '../../shared/api';
import styles from './App.module.css';

type ApiStatus = { state: 'loading' } | { state: 'ok'; version: string } | { state: 'error' };

/** Phase 1 placeholder: proves the React app and the Worker API share one origin. */
export function App() {
  const [status, setStatus] = useState<ApiStatus>({ state: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as HealthResponse;
        setStatus({ state: 'ok', version: body.version });
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus({ state: 'error' });
      });
    return () => controller.abort();
  }, []);

  return (
    <main className={styles.page}>
      <p className={styles.brand}>DoingAll</p>
      <h1 className={styles.title}>
        DO MORE. <span className={styles.accent}>MANAGE LESS.</span>
      </h1>
      <p className={styles.lead}>DoingAll v2 is being rebuilt. This page checks that the API is reachable.</p>
      {/* <output> has the implicit ARIA role "status", so screen readers announce changes. */}
      <output className={styles.status} data-state={status.state}>
        {status.state === 'loading' && 'Checking API…'}
        {status.state === 'ok' && `API online · v${status.version}`}
        {status.state === 'error' && 'API unreachable'}
      </output>
    </main>
  );
}
