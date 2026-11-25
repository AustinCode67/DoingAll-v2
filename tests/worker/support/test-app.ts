import { createApp } from '../../../worker/app';
import { testEnv } from '../helpers';
import { createTestDb } from './test-db';

/** In-memory stand-in for the Workers Rate Limiting binding: counts calls per key. */
export class FakeRateLimiter implements RateLimit {
  private counts = new Map<string, number>();
  readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  async limit({ key }: RateLimitOptions): Promise<RateLimitOutcome> {
    const n = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, n);
    return { success: n <= this.max };
  }
  reset() {
    this.counts.clear();
  }
}

export interface RequestOptions {
  method?: string;
  json?: unknown;
  body?: string;
  /** Extra headers; null removes a default (e.g. { Origin: null }). */
  headers?: Record<string, string | null>;
  ip?: string;
}

/** Calls the app like a browser on the app's own origin would, keeping cookies between calls. */
export class TestClient {
  readonly cookies = new Map<string, string>();
  private readonly app: ReturnType<typeof createApp>;
  private readonly env: Env;
  constructor(app: ReturnType<typeof createApp>, env: Env) {
    this.app = app;
    this.env = env;
  }

  async request(path: string, opts: RequestOptions = {}): Promise<Response> {
    const method = opts.method ?? (opts.json !== undefined ? 'POST' : 'GET');
    const headers: Record<string, string> = {};
    if (method !== 'GET' && method !== 'HEAD') headers.Origin = this.env.APP_ORIGIN;
    if (opts.json !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.ip) headers['CF-Connecting-IP'] = opts.ip;
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    for (const [k, v] of Object.entries(opts.headers ?? {})) {
      if (v === null) delete headers[k];
      else headers[k] = v;
    }
    const body = opts.json !== undefined ? JSON.stringify(opts.json) : opts.body;
    const res = await this.app.request(path, { method, headers, ...(body !== undefined ? { body } : {}) }, this.env);
    for (const setCookie of res.headers.getSetCookie()) {
      const [pair = '', ...attrs] = setCookie.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a));
      if (expired || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }

  post(path: string, json?: unknown, opts: RequestOptions = {}) {
    return this.request(path, { ...opts, method: 'POST', ...(json !== undefined ? { json } : {}) });
  }
}

export async function createTestApp(overrides: Partial<Env> = {}) {
  const t = await createTestDb();
  const limiters = {
    AUTH_LIMITER: new FakeRateLimiter(10),
    DEMO_LIMITER: new FakeRateLimiter(3),
    API_LIMITER: new FakeRateLimiter(120),
    AI_LIMITER: new FakeRateLimiter(6),
  };
  const env = testEnv({ ...limiters, ...overrides });
  const app = createApp({ getDb: () => t.db });
  return {
    app,
    env,
    db: t.db,
    pg: t.pg,
    limiters,
    client: (customEnv: Env = env) => new TestClient(app, customEnv),
    resetLimiters: () => Object.values(limiters).forEach((l) => l.reset()),
    close: t.close,
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
