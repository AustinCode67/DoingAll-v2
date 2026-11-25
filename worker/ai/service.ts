import type { AiResponse, AiUsage } from '../../shared/api';
import type { AiOperation } from '../../shared/schemas/ai';
import type { ContractOp } from './contracts';
import type { Db } from '../db/types';
import { buildInput, estimateNeurons, modelSpec, readOutput, worstCaseNeurons, type ModelSpec } from './models';

/** The only part of the Workers AI binding we use. */
export interface AiRunner {
  run(model: string, input: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
}

/** Anything with Zod's safeParse (classic or mini). */
export interface Validator<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export type FallbackReason = 'disabled' | 'budget' | 'unavailable' | 'invalid';

export type AttemptResult<T> =
  | { ok: true; value: T; calls: number; inputTokens: number; outputTokens: number; neurons: number | null }
  | { ok: false; reason: 'unavailable' | 'invalid'; calls: number; inputTokens: number; outputTokens: number; neurons: number | null; errorCode?: string };

/** Hard limit for every real AI call (each attempt). */
export const ATTEMPT_TIMEOUT_MS = 90_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('AI timeout'), { name: 'TimeoutError' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Documented Workers AI error codes (e.g. 3036 = daily allowance used up); never the message. */
function errorCode(err: unknown): string {
  if (err instanceof Error && err.name === 'TimeoutError') return 'timeout';
  const match = err instanceof Error ? /\b(\d{4})\b/.exec(err.message) : null;
  return match?.[1] ?? 'error';
}

/**
 * Call the model, validate strictly, and retry ONCE only when the output was malformed.
 * Provider errors and timeouts are not retried (they would only cost more neurons).
 * `neurons` is null when the true cost is unknown (e.g. a timeout: the model may still run).
 */
export async function attemptModel<T>(
  ai: AiRunner,
  spec: ModelSpec,
  op: ContractOp,
  input: Record<string, unknown>,
  schema: Validator<T>,
  extraCheck: (value: T) => boolean = () => true,
  timeoutMs = ATTEMPT_TIMEOUT_MS,
  /** Diagnostics hook for the evaluation harness (never used by the API). */
  observe?: (attempt: { retry: boolean; raw: unknown; valid: boolean }) => void,
): Promise<AttemptResult<T>> {
  let calls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let costKnown = true;
  const totals = () => ({ calls, inputTokens, outputTokens, neurons: costKnown ? estimateNeurons(spec, inputTokens, outputTokens) : null });

  for (const retry of [false, true]) {
    calls++;
    let raw: unknown;
    try {
      raw = await withTimeout(ai.run(spec.id, buildInput(spec, op, input, retry)), timeoutMs);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'timeout') costKnown = false;
      return { ok: false, reason: 'unavailable', ...totals(), errorCode: code };
    }
    const out = readOutput(raw);
    if (out.inputTokens === null || out.outputTokens === null) costKnown = false;
    inputTokens += out.inputTokens ?? 0;
    outputTokens += out.outputTokens ?? 0;
    const parsed = schema.safeParse(out.value);
    const valid = parsed.success && extraCheck(parsed.data);
    observe?.({ retry, raw, valid });
    if (parsed.success && valid) return { ok: true, value: parsed.data, ...totals() };
  }
  return { ok: false, reason: 'invalid', ...totals() };
}

// ---------------------------------------------------------------------------
// Daily NEURON budgets (ai_usage, UTC day = Workers AI reset at 00:00 UTC / 08:00 Malaysia).
// Before a call, the worst case for this request is reserved; afterwards it is replaced by
// the estimated actual cost (retries included). Unknown cost keeps the full reservation.
// ---------------------------------------------------------------------------

const TODAY_UTC = "(now() AT TIME ZONE 'UTC')::date";

/**
 * $1 user  $2 operation  $3 reservation  $4 user budget  $5 global budget.
 * Every use of $3 is cast to float8: a parameter used both in arithmetic (float8) and as a
 * numeric column value would otherwise get two inferred types (SQLSTATE 42P08).
 */
const RESERVE_SQL = `
WITH totals AS (
  SELECT coalesce(sum(neurons) FILTER (WHERE user_id = $1), 0)::float8 AS mine, coalesce(sum(neurons), 0)::float8 AS global
  FROM ai_usage WHERE day = ${TODAY_UTC}
), reserved AS (
  INSERT INTO ai_usage (day, user_id, operation, count, neurons)
  SELECT ${TODAY_UTC}, $1, $2, 1, ($3::float8)::numeric FROM totals
  WHERE totals.mine + $3::float8 <= $4::float8 AND totals.global + $3::float8 <= $5::float8
  ON CONFLICT (day, user_id, operation) DO UPDATE SET count = ai_usage.count + 1, neurons = ai_usage.neurons + EXCLUDED.neurons
  RETURNING day
)
SELECT (SELECT day::text FROM reserved) AS day, totals.mine, totals.global FROM totals`;

/** Replace the reservation by the actual cost. $1 day $2 user $3 op $4 reservation $5 actual */
const SETTLE_SQL = `
UPDATE ai_usage SET neurons = greatest(neurons - $4::numeric + $5::numeric, 0)
WHERE day = $1::date AND user_id = $2 AND operation = $3`;

const USAGE_SQL = `
SELECT coalesce(sum(neurons) FILTER (WHERE user_id = $1), 0)::float8 AS mine,
       coalesce(sum(count) FILTER (WHERE user_id = $1), 0)::int AS calls,
       coalesce(sum(neurons), 0)::float8 AS global
FROM ai_usage WHERE day = ${TODAY_UTC}`;

function nonNegative(value: string | undefined, fallback: number) {
  const n = Number.parseFloat(value ?? '');
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Daily neuron budgets from wrangler.jsonc vars (defaults: 300 user, 150 demo, 5,000 global). */
export function budgets(env: Env, isDemo: boolean) {
  return {
    user: isDemo ? nonNegative(env.AI_DAILY_DEMO_NEURONS, 150) : nonNegative(env.AI_DAILY_USER_NEURONS, 300),
    global: nonNegative(env.AI_DAILY_GLOBAL_NEURONS, 5000),
  };
}

export function nextResetIso(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export async function usageFor(env: Env, db: Db, user: { id: string; isDemo: boolean }): Promise<AiUsage> {
  const limits = budgets(env, user.isDemo);
  const [row] = await db.query<{ mine: number; calls: number; global: number }>(USAGE_SQL, [user.id]);
  const used = row?.mine ?? 0;
  return {
    neuronsUsedToday: round1(used),
    neuronBudget: limits.user,
    neuronsRemainingToday: round1(Math.max(0, limits.user - used)),
    callsToday: row?.calls ?? 0,
    resetsAt: nextResetIso(),
    aiAvailable: Boolean(modelSpec(env.AI_MODEL) && env.AI) && (row?.global ?? 0) < limits.global,
  };
}

// ---------------------------------------------------------------------------
// The full flow used by the API routes
// ---------------------------------------------------------------------------

export const NOTICES: Record<FallbackReason, string> = {
  disabled: 'AI is resting — showing a smart template.',
  budget: 'Today’s AI budget is used up — showing a smart template. AI is back after 08:00 Malaysia time.',
  unavailable: 'AI is resting — showing a smart template.',
  invalid: 'AI is resting — showing a smart template.',
};

export interface GenerateArgs<T> {
  env: Env;
  db: Db;
  user: { id: string; isDemo: boolean };
  op: AiOperation;
  input: Record<string, unknown>;
  schema: Validator<T>;
  extraCheck?: (value: T) => boolean;
  template: () => T;
  /** Prompt/schema contract when it differs from the usage operation (hybrid analyze uses "explain"). */
  contract?: ContractOp;
  /** Per-attempt timeout; only tests change it. */
  timeoutMs?: number;
}

export async function generate<T>(args: GenerateArgs<T>): Promise<AiResponse<T>> {
  const { env, db, user, op } = args;
  const started = Date.now();
  const spec = modelSpec(env.AI_MODEL);
  const limits = budgets(env, user.isDemo);

  const respond = (source: 'ai' | 'rules', result: T, reason: FallbackReason | null, usedNow: number, extra: Record<string, unknown> = {}): AiResponse<T> => {
    console.log(JSON.stringify({ event: 'ai_call', op, model: spec?.id ?? env.AI_MODEL ?? null, outcome: source, reason, ms: Date.now() - started, ...extra }));
    return { source, notice: reason ? NOTICES[reason] : null, result, neuronsRemainingToday: round1(Math.max(0, limits.user - usedNow)) };
  };

  if (!spec || !env.AI) {
    const usage = await usageFor(env, db, user);
    return respond('rules', args.template(), 'disabled', usage.neuronsUsedToday);
  }

  const contract = args.contract ?? op;
  const reservation = worstCaseNeurons(spec, contract, args.input);
  const [slot] = await db.query<{ day: string | null; mine: number }>(RESERVE_SQL, [user.id, op, reservation, limits.user, limits.global]);
  const before = slot?.mine ?? limits.user;
  if (!slot?.day) return respond('rules', args.template(), 'budget', before, { reservation });

  const result = await attemptModel(env.AI as unknown as AiRunner, spec, contract, args.input, args.schema, args.extraCheck, args.timeoutMs);
  // Unknown cost (timeout) keeps the full reservation; otherwise charge the estimated actual cost.
  const charged = result.neurons ?? reservation;
  await db.query(SETTLE_SQL, [slot.day, user.id, op, reservation, charged]);
  const metrics = { calls: result.calls, inputTokens: result.inputTokens, outputTokens: result.outputTokens, neurons: charged, reservation };
  if (!result.ok) return respond('rules', args.template(), result.reason, before + charged, { ...metrics, errorCode: result.errorCode ?? null });
  return respond('ai', result.value, null, before + charged, metrics);
}
