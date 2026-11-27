// Deploy guard: runs after `vite build`, before `wrangler deploy`.
//   1. Deletes the local-secrets copy the Cloudflare Vite plugin leaves in dist/ (it copies .dev.vars
//      next to the Worker so `vite preview` can run; deploying never needs it).
//   2. Fails if anything under dist/ is a secret-looking file, contains a value from a local env file
//      (.dev.vars*, .env*) or a credential-shaped string, or if the generated Worker config is not the
//      production "doingall" Worker.
// It never prints a secret: only file paths and variable NAMES.
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';

/** File names that must never be part of an upload. */
const FORBIDDEN_NAME = /^(\.dev\.vars(\..+)?|\.env(\..+)?|.+\.(pem|key|p12|pfx)|\.npmrc|id_(rsa|ed25519)|credentials?\.json)$/i;
/** Example files are meant to be committed and uploaded-safe (placeholders only). */
const ALLOWED_NAME = /\.example$/i;

/** Credential-shaped strings. The URL pattern excludes template placeholders such as `${user}`. */
const PATTERNS: [label: string, re: RegExp][] = [
  ['database URL with a password', /postgres(?:ql)?:\/\/[^\s"'`<>:@$]+:[^\s"'`<>@$]+@[^\s"'`<>/]+/i],
  ['Neon token (npg_...)', /npg_[A-Za-z0-9]{8,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Bearer JWT', /Bearer\s+eyJ[A-Za-z0-9_-]{10,}/],
  ['API key (sk-...)', /\bsk-[A-Za-z0-9]{20,}/],
];

/** Names that must not appear as Worker variables (secrets are set with `wrangler secret put`). */
const SECRET_VAR_NAME = /(DATABASE|DB)_?URL|SECRET|TOKEN|PASSWORD|PRIVATE|API_?KEY|CREDENTIAL/i;

/** The only Worker name this project may deploy to. */
export const WORKER_NAME = 'doingall';
/** v1 and other existing Workers that must never be targeted from this repo (project safety rule: never target the v1 Workers). */
const PROTECTED_NAMES = ['doingall-portfolio', 'doingall-portfolio-staging', 'doingall-api', 'doingall-api-staging'];

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** Non-example env files at the repo root, whose values are secrets. */
export function localEnvFiles(root: string): string[] {
  return readdirSync(root)
    .filter((name) => /^(\.dev\.vars(\..+)?|\.env(\..+)?)$/i.test(name) && !ALLOWED_NAME.test(name))
    .map((name) => join(root, name))
    .filter((path) => statSync(path).isFile());
}

/** Values worth matching, with the variable they came from. Public config values are skipped. */
export function secretNeedles(root: string): { name: string; value: string }[] {
  const needles: { name: string; value: string }[] = [];
  for (const file of localEnvFiles(root)) {
    let vars: Record<string, string | undefined>;
    try {
      vars = parseEnv(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    for (const [name, raw] of Object.entries(vars)) {
      const value = raw?.trim() ?? '';
      if (value.length < 8) continue;
      if (/^(development|production|test)$/i.test(value) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(value)) continue;
      needles.push({ name: `${basename(file)}:${name}`, value });
      // A connection string is also dangerous in pieces.
      try {
        const url = new URL(value);
        if (url.password) needles.push({ name: `${basename(file)}:${name} (password)`, value: decodeURIComponent(url.password) });
        if (url.username && url.username.length >= 4) needles.push({ name: `${basename(file)}:${name} (user)`, value: decodeURIComponent(url.username) });
        if (url.password && url.hostname.includes('.')) needles.push({ name: `${basename(file)}:${name} (host)`, value: url.hostname });
      } catch {
        // not a URL
      }
    }
  }
  return needles;
}

export interface GuardOptions {
  /** Repo root (where .dev.vars lives). */
  root: string;
  /** Build output folder, normally <root>/dist. */
  dist: string;
  /** The public production origin the Worker must be configured with. */
  expectedOrigin: string;
}

export interface GuardResult {
  /** Files the guard deleted (paths relative to root). */
  removed: string[];
  /** Everything that must stop the deploy. Empty means safe. */
  problems: string[];
  filesScanned: number;
}

export function runDeployGuard({ root, dist, expectedOrigin }: GuardOptions): GuardResult {
  const removed: string[] = [];
  const problems: string[] = [];
  const rel = (path: string) => relative(root, path).replaceAll('\\', '/');

  if (!existsSync(dist)) return { removed, problems: [`Build output not found: ${rel(dist)}. Run the build first.`], filesScanned: 0 };

  // 1. Delete the copy of the env files the Vite plugin leaves next to the Worker (dist/doingall/).
  //    A secret file anywhere else (for example dist/client/, which is uploaded as public assets)
  //    is not expected, so it is NOT removed quietly: step 2 reports it and stops the deploy.
  const workerDir = join(dist, 'doingall');
  if (existsSync(workerDir)) {
    for (const name of readdirSync(workerDir)) {
      if (/^(\.dev\.vars(\..+)?|\.env(\..+)?)$/i.test(name) && !ALLOWED_NAME.test(name)) {
        rmSync(join(workerDir, name), { force: true });
        removed.push(rel(join(workerDir, name)));
      }
    }
  }

  // 2. Anything secret-looking that is still there.
  const needles = secretNeedles(root);
  let filesScanned = 0;
  for (const file of walk(dist)) {
    filesScanned++;
    const name = basename(file);
    if (FORBIDDEN_NAME.test(name) && !ALLOWED_NAME.test(name)) problems.push(`${rel(file)}: secret-looking file name`);
    const text = readFileSync(file).toString('latin1');
    for (const { name: source, value } of needles) {
      if (text.includes(value)) problems.push(`${rel(file)}: contains the value of ${source}`);
    }
    for (const [label, re] of PATTERNS) {
      if (re.test(text)) problems.push(`${rel(file)}: contains a ${label}`);
    }
  }

  // 3. The generated Worker config must be the production "doingall" Worker, with no secrets as variables.
  const configPath = join(dist, 'doingall', 'wrangler.json');
  if (!existsSync(configPath)) {
    problems.push(`${rel(configPath)}: generated Worker config not found`);
  } else {
    const config = JSON.parse(readFileSync(configPath, 'utf8')) as { name?: string; vars?: Record<string, unknown>; account_id?: string };
    if (config.name !== WORKER_NAME) problems.push(`Worker name is "${String(config.name)}", expected "${WORKER_NAME}"`);
    if (config.name && PROTECTED_NAMES.includes(config.name)) problems.push(`Worker name "${config.name}" is a protected v1 Worker`);
    const vars = config.vars ?? {};
    for (const name of Object.keys(vars)) if (SECRET_VAR_NAME.test(name)) problems.push(`Worker variable "${name}" looks like a secret: use wrangler secret put`);
    if (vars.APP_ENV !== 'production') problems.push(`APP_ENV is "${String(vars.APP_ENV)}", expected "production"`);
    if (vars.APP_ORIGIN !== expectedOrigin) problems.push(`APP_ORIGIN is "${String(vars.APP_ORIGIN)}", expected "${expectedOrigin}"`);
  }

  return { removed, problems: [...new Set(problems)], filesScanned };
}

/** The production origin written in src/lib/site.ts (single source of truth for the site URL). */
export function readSiteUrl(root: string): string {
  const source = readFileSync(resolve(root, 'src', 'lib', 'site.ts'), 'utf8');
  const match = /SITE_URL\s*=\s*'([^']+)'/.exec(source);
  if (!match) throw new Error('SITE_URL not found in src/lib/site.ts');
  return match[1]!;
}
