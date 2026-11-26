// Bundle budget check (brief section 10). Run after `vite build`:
//   node scripts/check-bundle.ts
// - Landing page JS (the entry script + everything it imports statically) <= 120 KB gzip.
// - Each lazy chunk, with everything loaded on the way to it (nested lazy chunks included),
//   <= 200 KB gzip.
// - The landing set must not contain the workspace chunk.
// It reads dist/client/index.html and follows static `import ... from "./x.js"` edges, so it
// needs no Vite manifest (which would otherwise be published as a public static file).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(import.meta.dirname, '..', 'dist', 'client');
const ASSETS = join(DIST, 'assets');
const KB = 1000; // same unit Vite prints ("kB")
const LANDING_BUDGET = 120 * KB;
const ROUTE_BUDGET = 200 * KB;

// Rolldown writes module specifiers with either "double quotes" or `backticks`.
const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*["`]\.\/([^"`]+\.js)["`]/g;
const DYNAMIC_IMPORT = /\bimport\(\s*["`]\.\/([^"`]+\.js)["`]\s*\)/g;

const source = (file: string) => readFileSync(join(ASSETS, file), 'utf8');
const gzipSize = (file: string) => gzipSync(readFileSync(join(ASSETS, file)), { level: 9 }).length;

function closure(start: string, into = new Set<string>()): Set<string> {
  if (into.has(start)) return into;
  into.add(start);
  for (const [, dep] of source(start).matchAll(STATIC_IMPORT)) closure(dep!, into);
  return into;
}

const total = (files: Iterable<string>) => [...files].reduce((sum, f) => sum + gzipSize(f), 0);
const fmt = (bytes: number) => `${(bytes / KB).toFixed(2)} KB`;

const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const entry = /<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/.exec(html)?.[1];
if (!entry) throw new Error('No entry script found in dist/client/index.html. Run the build first.');

const landing = closure(entry);
const landingSize = total(landing);
const failures: string[] = [];

console.log(`Landing page: ${fmt(landingSize)} gzip (budget ${fmt(LANDING_BUDGET)}) — ${[...landing].join(', ')}`);
if (landingSize > LANDING_BUDGET) failures.push(`Landing JS is ${fmt(landingSize)}, over the ${fmt(LANDING_BUDGET)} budget.`);
if ([...landing].some((f) => f.startsWith('WorkspaceRoute'))) failures.push('The landing page loads the workspace chunk.');

// Lazy chunks can load further lazy chunks (the workspace shell loads its pages). For every lazy
// chunk, find what a visitor has downloaded once it renders: everything loaded on the way
// (landing + each parent chunk and its static imports) plus the chunk and its static imports.
// A chunk reachable by several paths is judged by the most expensive one.
const dynamicDeps = (file: string) => [...source(file).matchAll(DYNAMIC_IMPORT)].map((m) => m[1]!);
const worst = new Map<string, number>();
const visited = new Set<string>(landing);

// `fresh` = the files that just became loaded. Only their lazy imports are new decisions; the
// lazy imports of files loaded earlier were already explored one level up (this keeps the walk
// a tree instead of re-exploring every combination).
function visit(loaded: Set<string>, fresh: Iterable<string>): void {
  for (const file of fresh) {
    for (const dep of dynamicDeps(file)) {
      if (loaded.has(dep)) continue;
      const after = closure(dep, new Set(loaded));
      worst.set(dep, Math.max(worst.get(dep) ?? 0, total(after)));
      for (const f of after) visited.add(f);
      visit(after, [...after].filter((f) => !loaded.has(f)));
    }
  }
}
visit(new Set(landing), landing);

const routes = [...worst.entries()].sort((a, b) => b[1] - a[1]);
for (const [chunk, size] of routes) {
  console.log(`  ${chunk}: ${fmt(size)} gzip to render`);
  if (size > ROUTE_BUDGET) failures.push(`${chunk} needs ${fmt(size)}, over the ${fmt(ROUTE_BUDGET)} budget.`);
}
if (![...worst.keys()].some((f) => f.startsWith('WorkspaceRoute'))) failures.push('No lazy WorkspaceRoute chunk was found; the workspace is not code-split.');
console.log(`  ${routes.length} lazy chunks checked; largest ${routes[0] ? `${routes[0][0]} at ${fmt(routes[0][1])}` : 'none'} (budget ${fmt(ROUTE_BUDGET)}).`);

// Sanity check: every JS file in assets is reachable, so nothing escapes the budget.
const stray = readdirSync(ASSETS).filter((f) => f.endsWith('.js') && !visited.has(f));
if (stray.length) failures.push(`JS files not reachable from the entry (not measured): ${stray.join(', ')}`);

if (failures.length) {
  console.error(`\nBundle budget FAILED:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nBundle budget passed.');
