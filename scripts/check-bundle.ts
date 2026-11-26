// Bundle budget check (brief section 10). Run after `vite build`:
//   node scripts/check-bundle.ts
// - Landing page JS (the entry script + everything it imports statically) <= 120 KB gzip.
// - Each lazy route (entry set + the route chunk + its static imports)     <= 200 KB gzip.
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

// Lazy routes = chunks the landing set imports dynamically.
const lazyChunks = new Set<string>();
for (const file of landing) for (const [, dep] of source(file).matchAll(DYNAMIC_IMPORT)) if (!landing.has(dep!)) lazyChunks.add(dep!);
if (![...lazyChunks].some((f) => f.startsWith('WorkspaceRoute'))) failures.push('No lazy WorkspaceRoute chunk was found; the workspace is not code-split.');

for (const chunk of [...lazyChunks].sort()) {
  const route = closure(chunk, new Set(landing));
  const size = total(route);
  const own = total([...route].filter((f) => !landing.has(f)));
  console.log(`  ${chunk}: ${fmt(size)} gzip to render (${fmt(own)} beyond the landing set)`);
  if (size > ROUTE_BUDGET) failures.push(`${chunk} needs ${fmt(size)}, over the ${fmt(ROUTE_BUDGET)} budget.`);
}

// Sanity check: every JS file in assets is accounted for (entry set or reachable lazily).
const reachable = new Set(landing);
for (const chunk of lazyChunks) closure(chunk, reachable);
const stray = readdirSync(ASSETS).filter((f) => f.endsWith('.js') && !reachable.has(f));
if (stray.length) console.log(`  (not reachable from the entry: ${stray.join(', ')})`);

if (failures.length) {
  console.error(`\nBundle budget FAILED:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nBundle budget passed.');
