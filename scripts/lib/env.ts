// Reads DATABASE_URL from an env file without printing it.
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export const DEFAULT_ENV_FILE = '.dev.vars';

/** Value of `--name=value` or `--name value` from process.argv. */
export function argValue(name: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === `--${name}`) return args[i + 1];
    if (arg?.startsWith(`--${name}=`)) return arg.slice(name.length + 3);
  }
  return undefined;
}

export function readDatabaseUrl(envFile: string): string {
  if (!existsSync(envFile)) throw new Error(`Env file not found: ${envFile}`);
  const vars = parseEnv(readFileSync(envFile, 'utf8'));
  const url = vars.DATABASE_URL?.trim();
  if (!url) throw new Error(`DATABASE_URL is empty in ${envFile}. Paste the pooled Neon connection string there.`);
  return url;
}

export interface DatabaseTarget {
  /** Neon endpoint id, e.g. "ep-cool-darkness-123456" (identifies the branch, not a secret). */
  endpoint: string;
  region: string;
  database: string;
  pooled: boolean;
  isNeon: boolean;
}

/** Safe-to-print description of a connection string: never includes user or password. */
export function describeDatabaseUrl(url: string): DatabaseTarget {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must start with postgresql://');
  }
  const labels = parsed.hostname.split('.');
  const first = labels[0] ?? '';
  // Neon hosts look like ep-x-pooler.<cell, e.g. c-5>.<region, e.g. ap-southeast-1>.aws.neon.tech,
  // so pick the label shaped like a cloud region rather than a fixed position.
  const region = labels.find((l) => /^[a-z]{2}-[a-z]+-\d+$/.test(l)) ?? 'unknown region';
  return {
    endpoint: first.replace(/-pooler$/, ''),
    region,
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')) || '(default)',
    pooled: first.endsWith('-pooler'),
    isNeon: parsed.hostname.endsWith('.neon.tech'),
  };
}
