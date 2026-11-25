// Typed view of the Worker's environment variables (wrangler.jsonc "vars" + .dev.vars).

export function isProduction(env: Env): boolean {
  return env.APP_ENV === 'production';
}

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function demoActiveCap(env: Env): number {
  return positiveInt(env.DEMO_ACTIVE_CAP, 300);
}

/** Session lifetimes. Idle expiry slides; the absolute limit never moves. */
export const SESSION_IDLE = '7 days';
export const SESSION_ABSOLUTE = '30 days';
/** Extend the idle expiry at most this often, so normal requests do not write to the database. */
export const SESSION_REFRESH_AFTER = '1 hour';
export const DEMO_LIFETIME = '24 hours';

/** Largest JSON body accepted (a 20-step workflow with long descriptions fits comfortably). */
export const MAX_BODY_BYTES = 64 * 1024;
