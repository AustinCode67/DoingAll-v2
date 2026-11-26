// Pre-warm: Neon Free scales to zero after 5 idle minutes. Pages where a visitor is about to
// sign in (landing, login, register, join) fire one fire-and-forget GET /api/warm, so the
// database is awake by the time they submit. At most once every 4 minutes per tab.
import { useEffect } from 'react';

const INTERVAL_MS = 4 * 60 * 1000;
let lastWarm = 0;

export function warmDatabase(): void {
  const now = Date.now();
  if (now - lastWarm < INTERVAL_MS) return;
  lastWarm = now;
  // Result and errors are ignored on purpose.
  fetch('/api/warm', { method: 'GET', credentials: 'same-origin', cache: 'no-store', keepalive: true }).catch(() => {});
}

/** Warm once when the page mounts. */
export function useWarmDatabase(): void {
  useEffect(() => {
    warmDatabase();
  }, []);
}

/** Props for a button/link that warms the database on hover or keyboard focus. */
export const warmOnIntent = { onPointerEnter: warmDatabase, onFocus: warmDatabase };
