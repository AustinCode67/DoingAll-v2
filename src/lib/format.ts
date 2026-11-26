// Dates. The API uses Malaysia time for "today", so timestamps are shown in Malaysia time too.
const ZONE = 'Asia/Kuala_Lumpur';

const dateOnly = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: ZONE });
const timeOnly = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ZONE });

/** "2026-12-31" → "31 Dec 2026". Calendar dates have no time zone, so no shifting. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return dateOnly.format(new Date(`${value}T00:00:00Z`));
}

/** ISO timestamp → "27 Nov 2026, 14:05" (Malaysia time). */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return dateTime.format(new Date(value));
}

export function formatTime(value: string): string {
  return timeOnly.format(new Date(value));
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
