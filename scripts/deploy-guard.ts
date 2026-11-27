// npm.cmd run deploy:guard   (also runs inside deploy:dry and deploy, after the build)
// Deletes dist/doingall/.dev.vars and refuses to continue if anything secret would be uploaded.
// Prints file paths and variable names only, never values.
import { resolve } from 'node:path';
import { readSiteUrl, runDeployGuard } from './lib/deploy-guard.ts';

const root = resolve(import.meta.dirname, '..');
const result = runDeployGuard({ root, dist: resolve(root, 'dist'), expectedOrigin: readSiteUrl(root) });

for (const file of result.removed) console.log(`deploy guard: deleted local-only file ${file}`);
if (result.problems.length) {
  console.error(`\nDeploy guard FAILED. Nothing was uploaded. Fix this first:\n- ${result.problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`deploy guard: passed (${result.filesScanned} files under dist/ scanned; no secret files, values or credential patterns; Worker is "doingall" in production mode).`);
