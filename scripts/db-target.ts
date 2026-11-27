// npm.cmd run db:target -- --env-file .dev.vars --env-file .env.prod-migrate
// Shows WHICH Neon database each env file points at (endpoint id, region, database name, pooled
// or not) and whether the files point at different endpoints. It does NOT connect to anything and
// never prints the user, password or connection string. Used before the production migration to
// prove the production string is not the dev branch.
import { describeDatabaseUrl, readDatabaseUrl } from './lib/env.ts';

const files: string[] = [];
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--env-file' && args[i + 1]) files.push(args[++i]!);
  else if (args[i]?.startsWith('--env-file=')) files.push(args[i]!.slice('--env-file='.length));
}
if (files.length === 0) {
  console.error('Usage: npm.cmd run db:target -- --env-file <file> [--env-file <file> ...]');
  process.exit(2);
}

const targets = files.map((file) => ({ file, target: describeDatabaseUrl(readDatabaseUrl(file)) }));
for (const { file, target } of targets) {
  console.log(`${file}`);
  console.log(`  endpoint id : ${target.endpoint}`);
  console.log(`  region      : ${target.region}`);
  console.log(`  database    : ${target.database}`);
  console.log(`  connection  : ${target.pooled ? 'pooled (-pooler host)' : 'DIRECT (not pooled)'}`);
  console.log(`  Neon host   : ${target.isNeon ? 'yes' : 'NO (not *.neon.tech)'}`);
}

if (targets.length > 1) {
  const ids = targets.map((t) => t.target.endpoint);
  const allDifferent = new Set(ids).size === ids.length;
  console.log(`\n${allDifferent ? 'DIFFERENT: every file points at its own endpoint.' : 'SAME ENDPOINT: two files point at the same database. STOP.'}`);
  process.exit(allDifferent ? 0 : 1);
}
