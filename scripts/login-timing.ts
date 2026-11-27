// Measures sign-in time from this machine against a running DoingAll (brief, section 10).
//   npm.cmd run timing -- <baseUrl> [--scenario warm|cold|cold-prewarm|all] [--runs 3]
//                                   [--idle-minutes 6] [--prewarm-seconds 5]
//
//   warm          the database is awake (ready check right before): sign in 3 times
//   cold          wait the idle time first, then sign in WITHOUT pre-warm (what a visitor would see
//                 if the page never called /api/warm)
//   cold-prewarm  wait the idle time, fire GET /api/warm, wait 5 s (a visitor typing), then sign in
//
// It registers ONE throw-away account (timing-...@example.test, random password kept in memory),
// signs in and out with it, and prints its e-mail at the end so it can be deleted. Each timed
// sign-in is preceded by an untimed GET /api/health so the connection (DNS and TLS) is already
// open, like a browser that has loaded the page. Prints timings only: never passwords or cookies.
// Targets (brief): warm < 1000 ms; cold without pre-warm < 2000 ms; cold with pre-warm like warm.
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const positional = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] ?? '').startsWith('--'));
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};
const base = new URL(positional[0] ?? 'http://localhost:5173');
const origin = base.origin;
const scenario = opt('scenario', 'all');
const runs = Number(opt('runs', '3'));
const idleMinutes = Number(opt('idle-minutes', '6'));
const prewarmSeconds = Number(opt('prewarm-seconds', '5'));
if (!['warm', 'cold', 'cold-prewarm', 'all'].includes(scenario) || !(runs >= 1) || !(idleMinutes >= 0) || !(prewarmSeconds >= 0)) {
  console.error('Usage: npm.cmd run timing -- <baseUrl> [--scenario warm|cold|cold-prewarm|all] [--runs 3] [--idle-minutes 6] [--prewarm-seconds 5]');
  process.exit(2);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jar = new Map<string, string>();

async function call(path: string, init: { method?: string; json?: unknown } = {}) {
  const method = init.method ?? (init.json !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers.Origin = origin;
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(new URL(path, base), { method, headers, redirect: 'manual', signal: AbortSignal.timeout(60_000), ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}) });
  for (const line of res.headers.getSetCookie()) {
    const [pair = '', ...attrs] = line.split(';');
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (value === '' || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) jar.delete(name);
    else jar.set(name, value);
  }
  await res.arrayBuffer();
  return res;
}

const email = `timing-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.test`;
const password = `Aa1-${randomUUID()}`; // 40 bytes, within bcrypt's 72-byte limit; never printed

async function timedLogin(): Promise<number> {
  jar.clear();
  await call('/api/health'); // open the connection first, untimed
  const started = performance.now();
  const res = await call('/api/v1/auth/login', { json: { email, password } });
  const ms = performance.now() - started;
  if (res.status !== 200) throw new Error(`sign-in returned ${res.status}${res.status === 429 ? ' (rate limited: wait a minute)' : ''}`);
  await call('/api/v1/auth/logout', { method: 'POST' });
  return ms;
}

async function idle(minutes: number, label: string) {
  if (minutes <= 0) return;
  console.log(`      waiting ${minutes} min for the database to go idle (${label})...`);
  let left = minutes * 60;
  while (left > 0) {
    const step = Math.min(left, 60);
    await sleep(step * 1000);
    left -= step;
    if (left > 0) console.log(`      ... ${Math.ceil(left / 60)} min left`);
  }
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const results: Record<string, number[]> = {};
const wanted = (s: string) => scenario === 'all' || scenario === s;

console.log(`Login timing: ${origin}  (runs=${runs}, idle=${idleMinutes} min, pre-warm wait=${prewarmSeconds} s)\n`);

// One throw-away account (this also wakes the database).
const reg = await call('/api/v1/auth/register', { json: { fullName: 'Timing Test', email, password } });
if (reg.status !== 201) {
  console.error(`Could not create the timing account (status ${reg.status}).`);
  process.exit(1);
}
await call('/api/v1/auth/logout', { method: 'POST' });

try {
  if (wanted('warm')) {
    results.warm = [];
    for (let i = 1; i <= runs; i++) {
      await call('/api/ready'); // make sure it is awake
      const ms = await timedLogin();
      results.warm.push(ms);
      console.log(`warm          run ${i}: ${Math.round(ms)} ms`);
      await sleep(3000);
    }
  }
  if (wanted('cold-prewarm')) {
    results['cold-prewarm'] = [];
    for (let i = 1; i <= runs; i++) {
      await idle(idleMinutes, 'cold with pre-warm');
      void call('/api/warm').catch(() => {}); // fire and forget, like the page does
      await sleep(prewarmSeconds * 1000);
      const ms = await timedLogin();
      results['cold-prewarm'].push(ms);
      console.log(`cold+prewarm  run ${i}: ${Math.round(ms)} ms`);
    }
  }
  if (wanted('cold')) {
    results.cold = [];
    for (let i = 1; i <= runs; i++) {
      await idle(idleMinutes, 'cold, no pre-warm');
      const ms = await timedLogin();
      results.cold.push(ms);
      console.log(`cold          run ${i}: ${Math.round(ms)} ms`);
    }
  }
} catch (err) {
  console.error(`\nStopped: ${(err as Error).message}`);
  process.exitCode = 1;
}

console.log('\nSummary (ms, from this machine):');
const warmMedian = results.warm ? median(results.warm) : undefined;
const verdict = (name: string, xs: number[], limit: number | undefined, label: string) => {
  const ok = limit === undefined ? undefined : median(xs) < limit;
  console.log(`  ${name.padEnd(13)} median ${String(Math.round(median(xs))).padStart(5)}  min ${String(Math.round(Math.min(...xs))).padStart(5)}  max ${String(Math.round(Math.max(...xs))).padStart(5)}   ${ok === undefined ? '' : `${ok ? 'MEETS' : 'MISSES'} target ${label}`}`);
};
if (results.warm) verdict('warm', results.warm, 1000, '< 1000 ms');
if (results['cold-prewarm']) verdict('cold+prewarm', results['cold-prewarm'], warmMedian !== undefined ? Math.max(1000, warmMedian * 1.5) : 1000, warmMedian !== undefined ? '"feels like warm" (< max(1000 ms, 1.5 x warm median))' : '< 1000 ms');
if (results.cold) verdict('cold', results.cold, 2000, '< 2000 ms');
console.log(`\nThrow-away account used: ${email}  (delete it later with: delete from app_users where email = '${email}';)`);
