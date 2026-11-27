// The safety rule of the browser-test cleanup (scripts/lib/e2e-target.ts): it may only delete from
// the database whose endpoint the developer declared as E2E_DB_ENDPOINT. Fake endpoint ids only.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decideTeardown, readDeclaredEndpoint } from '../../scripts/lib/e2e-target.ts';

const DEV = 'ep-fake-dev-111111';
const PROD = 'ep-fake-prod-222222';
const url = (endpoint: string, { pooled = true, host = 'ap-southeast-1.aws.neon.tech' } = {}) =>
  `postgresql://some_user:some_password@${endpoint}${pooled ? '-pooler' : ''}.${host}/neondb?sslmode=require`;

describe('decideTeardown', () => {
  it('allows the cleanup when DATABASE_URL is the declared dev endpoint (pooled or direct host)', () => {
    expect(decideTeardown({ databaseUrl: url(DEV), declared: DEV })).toEqual({ allowed: true, endpoint: DEV });
    expect(decideTeardown({ databaseUrl: url(DEV, { pooled: false }), declared: DEV })).toEqual({ allowed: true, endpoint: DEV });
  });

  it('refuses when DATABASE_URL points at a different endpoint (a production string pasted by mistake)', () => {
    const decision = decideTeardown({ databaseUrl: url(PROD), declared: DEV });
    expect(decision.allowed).toBe(false);
    expect(decision).toMatchObject({ reason: expect.stringContaining(PROD) });
  });

  it('refuses when nothing is declared, so a missing setting can never mean "allow"', () => {
    for (const declared of [undefined, '', '   ']) {
      const decision = decideTeardown({ databaseUrl: url(DEV), declared: declared?.trim() || undefined });
      expect(decision.allowed).toBe(false);
      expect(decision).toMatchObject({ reason: expect.stringContaining('E2E_DB_ENDPOINT is not set') });
    }
  });

  it.each(['dev', 'ep', 'EP-FAKE-DEV-111111', 'ep-fake dev', 'postgresql://x'])('refuses a declaration that is not an endpoint id: %s', (declared) => {
    expect(decideTeardown({ databaseUrl: url(DEV), declared }).allowed).toBe(false);
  });

  it('refuses a DATABASE_URL that is not a valid PostgreSQL URL, or not a Neon host', () => {
    expect(decideTeardown({ databaseUrl: 'not a url', declared: DEV }).allowed).toBe(false);
    expect(decideTeardown({ databaseUrl: 'https://example.com/db', declared: DEV }).allowed).toBe(false);
    expect(decideTeardown({ databaseUrl: `postgresql://u:p@${DEV}.db.example.com/neondb`, declared: DEV }).allowed).toBe(false);
  });

  it('never puts the password or user name in its message', () => {
    const decision = decideTeardown({ databaseUrl: url(PROD), declared: DEV });
    expect(JSON.stringify(decision)).not.toMatch(/some_password|some_user/);
  });
});

describe('readDeclaredEndpoint', () => {
  let dir: string;
  beforeEach(() => {
    mkdirSync(join(process.cwd(), 'test-results'), { recursive: true });
    dir = mkdtempSync(join(process.cwd(), 'test-results', 'teardown-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads E2E_DB_ENDPOINT from the env file', () => {
    const file = join(dir, '.dev.vars');
    writeFileSync(file, `DATABASE_URL=${url(DEV)}\nE2E_DB_ENDPOINT=${DEV}\n`);
    expect(readDeclaredEndpoint(file, {})).toBe(DEV);
  });

  it('lets the environment override the file', () => {
    const file = join(dir, '.dev.vars');
    writeFileSync(file, `E2E_DB_ENDPOINT=${DEV}\n`);
    expect(readDeclaredEndpoint(file, { E2E_DB_ENDPOINT: PROD })).toBe(PROD);
  });

  it('returns nothing when the file or the line is missing', () => {
    expect(readDeclaredEndpoint(join(dir, 'does-not-exist'), {})).toBeUndefined();
    const file = join(dir, '.dev.vars');
    writeFileSync(file, `DATABASE_URL=${url(DEV)}\n`);
    expect(readDeclaredEndpoint(file, {})).toBeUndefined();
    writeFileSync(file, 'E2E_DB_ENDPOINT=\n');
    expect(readDeclaredEndpoint(file, {})).toBeUndefined();
  });
});
