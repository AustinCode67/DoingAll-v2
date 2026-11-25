import { describe, expect, it } from 'vitest';
import { DbError, toDbError } from '../../../worker/db/types';

describe('toDbError', () => {
  it('keeps only the SQLSTATE and constraint name', () => {
    const raw = Object.assign(new Error('duplicate key value violates unique constraint: Key (email)=(secret@example.com)'), {
      code: '23505',
      constraint: 'app_users_email_key',
      detail: 'Key (email)=(secret@example.com) already exists.',
    });
    const err = toDbError(raw);
    expect(err).toBeInstanceOf(DbError);
    expect(err).toMatchObject({ code: '23505', constraint: 'app_users_email_key' });
    expect(err.message).not.toContain('secret@example.com');
    expect(JSON.stringify(err)).not.toContain('secret');
  });

  it('maps timeouts and aborts to DB_TIMEOUT', () => {
    expect(toDbError(new DOMException('timed out', 'TimeoutError')).code).toBe('DB_TIMEOUT');
    expect(toDbError(Object.assign(new Error('aborted'), { name: 'AbortError' })).code).toBe('DB_TIMEOUT');
  });

  it('maps anything else to DB_UNAVAILABLE without its message', () => {
    const err = toDbError(new Error('connect ECONNREFUSED postgresql://user:pw@host/db'));
    expect(err.code).toBe('DB_UNAVAILABLE');
    expect(err.message).not.toContain('postgresql://');
  });
});
