// Smoke test for a running DoingAll (local or deployed):
//   npm.cmd run smoke                                          http://localhost:5173
//   npm.cmd run smoke -- https://doingall.austinyap0321.workers.dev [--require-ai] [--probe-rate-limit] [--headers]
//
// Checks: health, ready, landing HTML og tags, og-image.png, security headers, demo start, one
// customer create, one AI call, logout, an unknown API path, and a wrong-Origin write.
//   --require-ai          fail (instead of warn) if the AI call was answered by the rule-based template
//   --probe-rate-limit    send 14 bad logins from this IP to prove the AUTH rate limiter really blocks
//                         (only affects this IP for about a minute)
//   --headers             check the static security headers even on localhost (use with `npm run preview:e2e`)
// Prints names, statuses and timings only: never cookies, tokens or response bodies. Exit code 1 on any FAIL.
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const base = new URL(args.find((a) => !a.startsWith('--')) ?? 'http://localhost:5173');
const origin = base.origin;
const isLocal = ['localhost', '127.0.0.1'].includes(base.hostname);

let failures = 0;
let warnings = 0;
const jar = new Map<string, string>();

async function call(path: string, init: { method?: string; json?: unknown; headers?: Record<string, string>; timeoutMs?: number; cookies?: boolean } = {}) {
  const method = init.method ?? (init.json !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = { ...init.headers };
  if (method !== 'GET' && method !== 'HEAD' && !('Origin' in headers)) headers.Origin = origin;
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  if (init.cookies !== false && jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(new URL(path, base), {
    method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(init.timeoutMs ?? 30_000),
    ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
  });
  for (const line of res.headers.getSetCookie()) {
    const [pair = '', ...attrs] = line.split(';');
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (value === '' || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) jar.delete(name);
    else jar.set(name, value);
  }
  return res;
}

class Check extends Error {}
function must(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Check(message);
}
const note = (message: string) => {
  warnings++;
  console.log(`      WARN  ${message}`);
};

async function check(name: string, fn: () => Promise<string | void>) {
  const started = performance.now();
  try {
    const detail = await fn();
    console.log(`PASS  ${name} (${Math.round(performance.now() - started)} ms)${detail ? ` - ${detail}` : ''}`);
  } catch (err) {
    failures++;
    const message = err instanceof Check ? err.message : `${(err as Error).name}: ${(err as Error).message}`;
    console.log(`FAIL  ${name} (${Math.round(performance.now() - started)} ms) - ${message}`);
  }
}

const isJson = (res: Response) => (res.headers.get('content-type') ?? '').startsWith('application/json');
const rand = Math.random().toString(36).slice(2, 8);
let orgId = '';

console.log(`Smoke test: ${origin}${isLocal ? ' (local)' : ''}\n`);

await check('GET /api/health', async () => {
  const res = await call('/api/health');
  must(res.status === 200, `status ${res.status}`);
  must(isJson(res), 'not JSON');
  const body = (await res.json()) as { status?: string; version?: string };
  must(body.status === 'ok', 'status is not "ok"');
  must(res.headers.get('cache-control') === 'no-store', 'Cache-Control is not no-store');
  must(res.headers.get('x-content-type-options') === 'nosniff', 'missing X-Content-Type-Options: nosniff');
  return `version ${body.version}`;
});

await check('GET /api/ready (reaches the database)', async () => {
  const res = await call('/api/ready');
  must(res.status === 200, `status ${res.status}${res.status === 503 ? ' (database unreachable or waking)' : ''}`);
  must(((await res.json()) as { status?: string }).status === 'ready', 'status is not "ready"');
});

await check('landing HTML has the title, canonical and Open Graph / Twitter tags', async () => {
  const res = await call('/');
  must(res.status === 200, `status ${res.status}`);
  const html = await res.text();
  const tag = (attr: string, key: string) => new RegExp(`<meta[^>]*${attr}="${key}"[^>]*content="([^"]*)"`).exec(html)?.[1];
  must(/<title>DoingAll \| AI-Powered Business Management<\/title>/.test(html), 'title is wrong');
  must(/<link[^>]*rel="canonical"[^>]*href="https:\/\/[^"]+"/.test(html), 'no absolute canonical URL');
  must(tag('property', 'og:title'), 'no og:title');
  must(tag('property', 'og:description'), 'no og:description');
  must(/^https:\/\/.+\/og-image\.png$/.test(tag('property', 'og:image') ?? ''), 'og:image is not an absolute https URL');
  must(tag('name', 'twitter:card') === 'summary_large_image', 'no twitter:card');
  must(/^https:\/\/.+\/og-image\.png$/.test(tag('name', 'twitter:image') ?? ''), 'twitter:image is not an absolute https URL');
  if (!isLocal) must(tag('property', 'og:url')?.startsWith(origin), `og:url does not start with ${origin}`);
});

await check('/og-image.png is a PNG under 300 KB', async () => {
  const res = await call('/og-image.png');
  must(res.status === 200, `status ${res.status}`);
  must(res.headers.get('content-type') === 'image/png', `content-type ${res.headers.get('content-type')}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  must(bytes.length < 300_000, `${bytes.length} bytes`);
  return `${(bytes.length / 1000).toFixed(0)} KB`;
});

if (isLocal && !flags.has('--headers')) {
  console.log('SKIP  static security headers (the dev server does not apply public/_headers; use `npm.cmd run preview:e2e` with --headers)');
} else {
  await check('static security headers', async () => {
    const res = await call('/');
    const h = (name: string) => res.headers.get(name) ?? '';
    must(h('content-security-policy').includes("default-src 'self'") && h('content-security-policy').includes("script-src 'self'"), 'CSP missing or weak');
    must(/max-age=\d{7,}/.test(h('strict-transport-security')), 'HSTS missing');
    must(h('x-content-type-options') === 'nosniff', 'X-Content-Type-Options missing');
    must(h('x-frame-options') === 'DENY', 'X-Frame-Options missing');
    must(h('referrer-policy') === 'strict-origin-when-cross-origin', 'Referrer-Policy missing');
    must(h('permissions-policy') !== '', 'Permissions-Policy missing');
    const app = await call('/app/');
    must(app.headers.get('x-robots-tag') === 'noindex, nofollow', 'X-Robots-Tag missing on /app/');
  });
}

await check('write from a foreign Origin is refused (CSRF)', async () => {
  const res = await call('/api/v1/auth/login', { json: { email: 'nobody@example.com', password: 'wrong password here' }, headers: { Origin: 'https://evil.example' }, cookies: false });
  must(res.status === 403, `status ${res.status}, expected 403`);
});

await check('POST /api/v1/demo/start creates a demo workspace', async () => {
  const res = await call('/api/v1/demo/start', { method: 'POST' });
  must(res.status === 201, `status ${res.status}${res.status === 429 ? ' (rate limited: wait a minute)' : res.status === 503 ? ' (demo capacity or database)' : ''}`);
  const body = (await res.json()) as { user?: { isDemo?: boolean }; workspaces?: { id: string }[] };
  must(body.user?.isDemo === true, 'user is not a demo user');
  must(body.workspaces?.length === 1 && body.workspaces[0]?.id, 'no workspace returned');
  must(jar.size >= 1, 'no session cookie was set');
  orgId = body.workspaces[0]!.id;
});

await check('create a customer in the demo workspace and read it back', async () => {
  must(orgId, 'no workspace (demo start failed)');
  const created = await call(`/api/v1/organizations/${orgId}/customers`, { json: { name: `Smoke test ${rand}`, email: '', phone: '', status: 'LEAD', notes: '' } });
  must(created.status === 201, `status ${created.status}`);
  const customer = (await created.json()) as { id?: string; name?: string };
  must(customer.id, 'no id returned');
  const read = await call(`/api/v1/organizations/${orgId}/customers/${customer.id}`);
  must(read.status === 200, `read-back status ${read.status}`);
  must(((await read.json()) as { name?: string }).name === `Smoke test ${rand}`, 'read-back name differs');
});

await check('one AI call (suggest workflow)', async () => {
  must(orgId, 'no workspace (demo start failed)');
  const res = await call(`/api/v1/organizations/${orgId}/ai/suggest-workflow`, { json: { goal: 'Onboard a new customer from first enquiry to signed contract' }, timeoutMs: 120_000 });
  must(res.status === 200, `status ${res.status}${res.status === 429 ? ' (rate limited)' : ''}`);
  const body = (await res.json()) as { source?: string; result?: { steps?: unknown[] }; notice?: string };
  must(body.source === 'ai' || body.source === 'rules', `unexpected source "${body.source}"`);
  must(Array.isArray(body.result?.steps) && body.result.steps.length >= 3, 'fewer than 3 steps in the draft');
  if (body.source === 'rules') {
    if (flags.has('--require-ai')) throw new Check('answered by the rule-based template, but --require-ai was set');
    note(`answered by the rule-based template (${isLocal ? 'expected: local dev has no AI binding' : 'AI did not answer: check the Workers AI binding and the daily budget'})`);
  }
  return `source=${body.source}, ${body.result!.steps!.length} steps`;
});

await check('logout ends the session', async () => {
  const out = await call('/api/v1/auth/logout', { method: 'POST' });
  must(out.status === 204, `logout status ${out.status}`);
  const me = await call('/api/v1/auth/me');
  must(me.status === 401, `after logout /auth/me returned ${me.status}, expected 401`);
});

await check('unknown API path returns a JSON 404', async () => {
  const res = await call(`/api/v1/does-not-exist-${rand}`);
  must(res.status === 404, `status ${res.status}`);
  must(isJson(res), 'not JSON');
  must(((await res.json()) as { error?: { code?: string } }).error?.code === 'NOT_FOUND', 'error.code is not NOT_FOUND');
});

if (flags.has('--probe-rate-limit')) {
  await check('AUTH rate limiter really blocks (14 bad logins from this IP)', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 14; i++) {
      const res = await call('/api/v1/auth/login', { json: { email: `probe-${rand}@example.com`, password: 'wrong password here' }, cookies: false });
      codes.push(res.status);
      await res.arrayBuffer();
    }
    const blocked = codes.filter((c) => c === 429).length;
    must(codes.every((c) => c === 401 || c === 429), `unexpected statuses: ${[...new Set(codes)].join(', ')}`);
    must(blocked > 0, 'no 429 after 14 attempts: the rate limiter is NOT blocking (binding missing or unsupported on this plan)');
    return `${blocked} of 14 attempts got 429`;
  });
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}${warnings ? ` (${warnings} warning${warnings > 1 ? 's' : ''})` : ''}`);
process.exit(failures === 0 ? 0 : 1);
