// Generates public/og-image.png (1200x630) from the real landing hero.
//   1. Start the app:   npm.cmd run dev        (or npm.cmd run preview)
//   2. Run:             node scripts/make-og-image.ts [baseUrl]      default http://localhost:5173
// The image is a screenshot of the live landing page's first screen, so it always matches the
// real design. Motion is switched off so the orbit and the diagram lines are in a fixed position.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const baseUrl = process.argv[2] ?? 'http://localhost:5173';
const out = join(import.meta.dirname, '..', 'public', 'og-image.png');
const MAX_BYTES = 300_000; // brief, section 10

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await context.newPage();
  // The page pre-warms the database on load; a link preview must not do that.
  await page.route('**/api/warm', (route) => route.fulfill({ status: 204 }));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.screenshot({ path: out, type: 'png' });
} finally {
  await browser.close();
}

const bytes = statSync(out).size;
console.log(`Wrote ${out} (${(bytes / 1000).toFixed(1)} KB)`);
if (bytes > MAX_BYTES) {
  console.error(`og-image.png is ${bytes} bytes, over the ${MAX_BYTES} byte budget.`);
  process.exit(1);
}
