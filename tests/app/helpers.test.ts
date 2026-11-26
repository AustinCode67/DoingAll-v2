import { describe, expect, it } from 'vitest';
import { qs } from '../../src/features/workspace/data';
import { ApiError, shouldRetry } from '../../src/lib/api';
import { issuesToErrors, serverErrors } from '../../src/lib/form';
import { formatDate, formatDateTime, plural } from '../../src/lib/format';
import { safeNext } from '../../src/lib/safe-next';

describe('qs', () => {
  it('keeps real values, drops empty ones, and encodes', () => {
    expect(qs({ q: 'a b&c', status: '', page: 2, overdue: false, flag: true, none: null, missing: undefined })).toBe('?q=a+b%26c&page=2&flag=true');
    expect(qs({})).toBe('');
  });
});

describe('dates', () => {
  it('shows a calendar date without shifting it across time zones', () => {
    expect(formatDate('2026-12-31')).toBe('31 Dec 2026');
    expect(formatDate('2026-01-01')).toBe('1 Jan 2026');
  });
  it('shows a dash for no date', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
  });
  it('shows timestamps in Malaysia time (UTC+8)', () => {
    expect(formatDateTime('2026-11-27T16:30:00Z')).toBe('28 Nov 2026, 00:30');
  });
});

describe('plural', () => {
  it('uses the singular only for exactly one', () => {
    expect([0, 1, 2].map((n) => plural(n, 'task'))).toEqual(['0 tasks', '1 task', '2 tasks']);
  });
});

describe('safeNext (the post-login redirect must stay inside the app)', () => {
  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '', 'app'])('refuses %j', (value) => {
    expect(safeNext(value)).toBe('/app');
  });
  it('allows paths inside the app, with query strings', () => {
    expect(safeNext('/app/w/123/tasks?view=board')).toBe('/app/w/123/tasks?view=board');
    expect(safeNext(null, '/x')).toBe('/x');
  });
});

describe('form errors', () => {
  it('maps schema issues to field ids, one per field, in form order', () => {
    const errors = issuesToErrors(
      [
        { path: ['password'], message: 'Too short.' },
        { path: ['email'], message: 'Bad email.' },
        { path: ['email'], message: 'Second email problem.' },
        { path: [], message: 'Whole form.' },
      ],
      'login',
      ['email', 'password'],
    );
    expect(errors).toEqual([
      { field: null, message: 'Whole form.' },
      { field: 'login-email', message: 'Bad email.' },
      { field: 'login-password', message: 'Too short.' },
    ]);
  });
  it('maps server validation details and falls back to a single message', () => {
    const detail = new ApiError(400, 'VALIDATION_FAILED', 'Invalid', [{ path: 'email', message: 'Taken.' }]);
    expect(serverErrors(detail, 'register', ['email'])).toEqual([{ field: 'register-email', message: 'Taken.' }]);
    expect(serverErrors(new ApiError(429, 'RATE_LIMITED', 'x'), 'register', ['email'])).toEqual([{ field: null, message: 'Too many attempts. Please wait a minute and try again.' }]);
  });
});

describe('shouldRetry (queries retry at most once, never on 4xx)', () => {
  it('retries a network or server error once', () => {
    expect(shouldRetry(0, new ApiError(0, 'NETWORK_ERROR', 'offline'))).toBe(true);
    expect(shouldRetry(0, new ApiError(503, 'SERVICE_UNAVAILABLE', 'waking'))).toBe(true);
    expect(shouldRetry(1, new ApiError(503, 'SERVICE_UNAVAILABLE', 'waking'))).toBe(false);
  });
  it('does not retry client errors', () => {
    for (const status of [400, 401, 403, 404, 409, 429]) expect(shouldRetry(0, new ApiError(status, 'FORBIDDEN', 'no'))).toBe(false);
  });
});
