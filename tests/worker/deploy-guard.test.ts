// The deploy guard (scripts/lib/deploy-guard.ts): nothing secret may be uploaded, and only the
// production "doingall" Worker may be deployed. Uses throw-away folders and fake secrets.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runDeployGuard } from '../../scripts/lib/deploy-guard.ts';

const ORIGIN = 'https://doingall.example.workers.dev';
const PASSWORD = 'Zx9-fake-password-0042';
const DB_URL = `postgresql://fake_owner:${PASSWORD}@ep-fake-pooler.ap-southeast-1.aws.neon.tech/fakedb?sslmode=require`;

let root: string;
const dist = () => join(root, 'dist');
function write(path: string, content: string) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}
const config = (over: Record<string, unknown> = {}, vars: Record<string, unknown> = {}) =>
  JSON.stringify({ name: 'doingall', main: 'index.js', vars: { APP_ENV: 'production', APP_ORIGIN: ORIGIN, AI_MODEL: 'x', ...vars }, ...over });
const run = () => runDeployGuard({ root, dist: dist(), expectedOrigin: ORIGIN });

beforeEach(() => {
  mkdirSync(join(process.cwd(), 'test-results'), { recursive: true });
  root = mkdtempSync(join(process.cwd(), 'test-results', 'guard-'));
  write('.dev.vars', `DATABASE_URL=${DB_URL}\nAPP_ENV=development\nAPP_ORIGIN=http://localhost:5173\n`);
  write('dist/client/index.html', '<!doctype html><title>ok</title>');
  write('dist/client/assets/app.js', 'console.log("hello")');
  write('dist/doingall/index.js', 'export default {}; const t = `postgresql://${u(o.user)}:${u(o.password)}@${u(o.host)}`;');
  write('dist/doingall/wrangler.json', config());
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('a clean build', () => {
  it('passes', () => {
    const result = run();
    expect(result.problems).toEqual([]);
    expect(result.filesScanned).toBeGreaterThan(0);
  });

  it('deletes the .dev.vars copy the Vite plugin leaves in dist/doingall, then passes', () => {
    write('dist/doingall/.dev.vars', `DATABASE_URL=${DB_URL}\n`);
    const result = run();
    expect(result.removed).toEqual(['dist/doingall/.dev.vars']);
    expect(existsSync(join(dist(), 'doingall', '.dev.vars'))).toBe(false);
    expect(result.problems).toEqual([]);
  });

  it('does not mistake the Neon driver template (postgresql://${user}:${password}@${host}) for a credential', () => {
    expect(run().problems).toEqual([]);
  });
});

describe('secrets in the upload', () => {
  it('fails on a .env or .dev.vars file in the public assets, and does not delete it silently', () => {
    write('dist/client/.env', 'X=1');
    write('dist/client/assets/.dev.vars.bak', 'Y=2');
    const result = run();
    expect(result.problems).toEqual(expect.arrayContaining(['dist/client/.env: secret-looking file name', 'dist/client/assets/.dev.vars.bak: secret-looking file name']));
    expect(result.removed).toEqual([]);
    expect(existsSync(join(dist(), 'client', '.env'))).toBe(true);
  });

  it.each(['server.pem', 'private.key', 'cert.p12', '.npmrc'])('fails on %s', (name) => {
    write(`dist/client/${name}`, 'x');
    expect(run().problems).toContain(`dist/client/${name}: secret-looking file name`);
  });

  it('allows .example files', () => {
    write('dist/client/.env.example', 'DATABASE_URL=');
    expect(run().problems).toEqual([]);
  });

  it('fails when an asset contains the DATABASE_URL, its password or its host, naming the variable but never the value', () => {
    write('dist/client/assets/leak.js', `const a="${DB_URL}"; const b="${PASSWORD}"; const c="ep-fake-pooler.ap-southeast-1.aws.neon.tech";`);
    const result = run();
    const text = result.problems.join('\n');
    expect(text).toContain('dist/client/assets/leak.js: contains the value of .dev.vars:DATABASE_URL');
    expect(text).toContain('(password)');
    expect(text).toContain('(host)');
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain('fake_owner');
  });

  it('checks every local env file, including .env.prod-migrate (the production string)', () => {
    write('.env.prod-migrate', 'DATABASE_URL=postgresql://prod_owner:Prod-Pass-777-xyz@ep-prod-pooler.ap-southeast-1.aws.neon.tech/prod\n');
    write('dist/doingall/index.js', 'const x = "Prod-Pass-777-xyz";');
    const text = run().problems.join('\n');
    expect(text).toContain('.env.prod-migrate:DATABASE_URL (password)');
    expect(text).not.toContain('Prod-Pass-777-xyz');
  });

  it('fails on credential-shaped strings even without a matching env file', () => {
    rmSync(join(root, '.dev.vars'));
    write('dist/client/assets/a.js', 'x="postgres://someone:hunter2hunter2@db.example.com/app"');
    write('dist/client/assets/b.js', 'k="npg_AbCdEf123456"');
    write('dist/client/assets/c.js', '-----BEGIN PRIVATE KEY-----');
    const text = run().problems.join('\n');
    expect(text).toContain('a.js: contains a database URL with a password');
    expect(text).toContain('b.js: contains a Neon token');
    expect(text).toContain('c.js: contains a private key block');
  });
});

describe('the Worker config', () => {
  it('must be named "doingall"', () => {
    write('dist/doingall/wrangler.json', config({ name: 'something-else' }));
    expect(run().problems).toContain('Worker name is "something-else", expected "doingall"');
  });

  it.each(['doingall-portfolio', 'doingall-portfolio-staging', 'doingall-api', 'doingall-api-staging'])('refuses the protected v1 Worker %s', (name) => {
    write('dist/doingall/wrangler.json', config({ name }));
    expect(run().problems).toContain(`Worker name "${name}" is a protected v1 Worker`);
  });

  it('refuses a secret-looking variable, a non-production APP_ENV and a wrong APP_ORIGIN', () => {
    write('dist/doingall/wrangler.json', config({}, { DATABASE_URL: 'x', API_KEY: 'y', APP_ENV: 'development', APP_ORIGIN: 'http://localhost:5173' }));
    const text = run().problems.join('\n');
    expect(text).toContain('Worker variable "DATABASE_URL" looks like a secret');
    expect(text).toContain('Worker variable "API_KEY" looks like a secret');
    expect(text).toContain('APP_ENV is "development", expected "production"');
    expect(text).toContain('APP_ORIGIN is "http://localhost:5173"');
  });

  it('fails when the generated config is missing, or there is no build at all', () => {
    rmSync(join(dist(), 'doingall', 'wrangler.json'));
    expect(run().problems.join()).toContain('generated Worker config not found');
    rmSync(dist(), { recursive: true });
    expect(run().problems.join()).toContain('Build output not found');
  });
});
