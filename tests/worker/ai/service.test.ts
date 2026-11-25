import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { suggestionSchema } from '../../../shared/schemas/ai';
import { buildInput, MODELS, readOutput, worstCaseNeurons } from '../../../worker/ai/models';
import { attemptModel, generate } from '../../../worker/ai/service';
import { suggestTemplate } from '../../../worker/ai/templates';
import { testEnv } from '../helpers';
import { bcryptHash, count, insertUser } from '../support/fixtures';
import { createTestDb, type TestDb } from '../support/test-db';
import { fail, FakeAi, hang, ok, VALID_SUGGESTION } from './fake-ai';

const GRANITE = MODELS['@cf/ibm-granite/granite-4.0-h-micro']!;
const input = { industry: 'RETAIL', businessDescription: 'Business: Test.', goal: 'Onboard new clients' };

describe('attemptModel', () => {
  it('returns valid output after one call, with tokens and estimated neurons', async () => {
    const ai = new FakeAi([ok(VALID_SUGGESTION, 1000, 500)]);
    const r = await attemptModel(ai, GRANITE, 'suggest', input, suggestionSchema);
    expect(r).toMatchObject({ ok: true, calls: 1, inputTokens: 1000, outputTokens: 500 });
    expect(r.neurons).toBeCloseTo((1000 * 1542 + 500 * 10158) / 1e6, 6);
  });

  it('retries once on malformed output (and says so in the retry prompt)', async () => {
    const ai = new FakeAi([ok('Sure! Here is your workflow: {broken'), ok(VALID_SUGGESTION)]);
    const r = await attemptModel(ai, GRANITE, 'suggest', input, suggestionSchema);
    expect(r).toMatchObject({ ok: true, calls: 2, inputTokens: 1800 });
    const retryPrompt = (ai.calls[1]!.input.messages as { content: string }[])[1]!.content;
    expect(retryPrompt).toContain('previous output failed validation');
  });

  it('gives up after two invalid outputs (extra field = schema violation)', async () => {
    const bad = { ...VALID_SUGGESTION, secret: 'x' };
    const ai = new FakeAi([ok(bad), ok(bad)]);
    expect(await attemptModel(ai, GRANITE, 'suggest', input, suggestionSchema)).toMatchObject({ ok: false, reason: 'invalid', calls: 2 });
  });

  it('does not retry provider errors or timeouts, and never exposes the message', async () => {
    const quota = await attemptModel(new FakeAi([fail('AiError: 3036: You have used up your daily free allocation')]), GRANITE, 'suggest', input, suggestionSchema);
    expect(quota).toEqual({ ok: false, reason: 'unavailable', calls: 1, inputTokens: 0, outputTokens: 0, neurons: 0, errorCode: '3036' });
    const slow = await attemptModel(new FakeAi([hang()]), GRANITE, 'suggest', input, suggestionSchema, undefined, 50);
    expect(slow).toMatchObject({ ok: false, reason: 'unavailable', calls: 1, errorCode: 'timeout' });
  });
});

describe('model adapters', () => {
  it('ask each model for JSON in the format it accepts', () => {
    const granite = buildInput(GRANITE, 'suggest', input, false);
    expect(granite).toMatchObject({ max_tokens: 2200, temperature: 0.25, response_format: { type: 'json_schema' } });
    const gemma = buildInput(MODELS['@cf/google/gemma-4-26b-a4b-it']!, 'suggest', input, false);
    expect(gemma).toMatchObject({ max_completion_tokens: 2200, response_format: { type: 'json_schema', json_schema: { name: 'doingall_suggest', strict: true } } });
    expect(buildInput(MODELS['@cf/mistralai/mistral-small-3.1-24b-instruct']!, 'suggest', input, false)).toHaveProperty('guided_json');
    expect(buildInput(MODELS['@cf/openai/gpt-oss-20b']!, 'suggest', input, true)).toMatchObject({ reasoning: { effort: 'low' }, temperature: 0.15 });
    // User text is labelled as data, and the system prompt is v1's.
    const messages = granite.messages as { role: string; content: string }[];
    expect(messages[0]!.content).toContain('untrusted user data');
    expect(messages[1]!.content).toContain('<workflow_goal>\nOnboard new clients\n</workflow_goal>');
  });

  it('read every response shape', () => {
    const v = { a: 1 };
    expect(readOutput({ response: v, usage: { prompt_tokens: 1, completion_tokens: 2 } })).toEqual({ value: v, inputTokens: 1, outputTokens: 2 });
    expect(readOutput({ response: '```json\n{"a":1}\n```' }).value).toEqual(v);
    expect(readOutput({ choices: [{ message: { content: 'Here: {"a":1} done' } }], usage: { prompt_tokens: 5, completion_tokens: 6 } })).toEqual({ value: v, inputTokens: 5, outputTokens: 6 });
    expect(readOutput({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: '{"a":1}' }] }], usage: { input_tokens: 7, output_tokens: 8 } })).toEqual({ value: v, inputTokens: 7, outputTokens: 8 });
    expect(readOutput({ response: 'no json here' }).value).toBeUndefined();
    expect(readOutput({ response: '[1,2]' }).value).toBeUndefined(); // arrays are not objects
  });
});

describe('generate: neuron budgets, fallbacks and usage records', () => {
  let t: TestDb;
  let hash: string;
  beforeAll(async () => {
    t = await createTestDb();
    hash = await bcryptHash(t.db);
  });
  afterAll(async () => {
    await t.close();
  });

  const run = (env: Env, user: { id: string; isDemo: boolean }, timeoutMs?: number) =>
    generate({ env, db: t.db, user, op: 'suggest', input, schema: suggestionSchema, template: () => suggestTemplate({ goal: input.goal, industry: 'RETAIL' }), ...(timeoutMs ? { timeoutMs } : {}) });
  const spent = async (id: string) => Number((await t.db.query<{ n: number }>('SELECT coalesce(sum(neurons), 0)::float8 AS n FROM ai_usage WHERE user_id = $1', [id]))[0]!.n);
  const reservation = worstCaseNeurons(GRANITE, 'suggest', input);
  const cost = (inTok: number, outTok: number) => (inTok * GRANITE.neuronsPerMIn + outTok * GRANITE.neuronsPerMOut) / 1e6;

  it('uses the template (and records nothing) when AI is switched off', async () => {
    const id = await insertUser(t.db, { passwordHash: hash });
    const r = await run(testEnv({ AI_MODEL: 'template-only', AI: new FakeAi() as unknown as Ai }), { id, isDemo: false });
    expect(r).toMatchObject({ source: 'template', notice: 'AI is resting — showing a smart template.', neuronsRemainingToday: 300 });
    expect(suggestionSchema.safeParse(r.result).success).toBe(true);
    expect(await count(t.db, 'ai_usage WHERE user_id = $1', [id])).toBe(0);
  });

  it('charges the estimated actual cost, and refuses once the worst case no longer fits the budget', async () => {
    const id = await insertUser(t.db, { passwordHash: hash });
    const ai = new FakeAi([ok(VALID_SUGGESTION, 900, 400), ok(VALID_SUGGESTION)]);
    const env = testEnv({ AI_MODEL: GRANITE.id, AI: ai as unknown as Ai, AI_DAILY_USER_NEURONS: String(reservation + 1) });
    const first = await run(env, { id, isDemo: false });
    expect(first.source).toBe('ai');
    expect(await spent(id)).toBeCloseTo(cost(900, 400), 3); // reservation replaced by the real cost
    const second = await run(env, { id, isDemo: false });
    expect(second.source).toBe('template');
    expect(second.notice).toMatch(/08:00 Malaysia time/);
    expect(ai.calls).toHaveLength(1);
    expect(reservation).toBeGreaterThan(cost(900, 400) * 2); // the reservation really is a worst case
  });

  it('counts retries in the cost', async () => {
    const id = await insertUser(t.db, { passwordHash: hash });
    const env = testEnv({ AI_MODEL: GRANITE.id, AI: new FakeAi([ok('not json', 900, 400), ok(VALID_SUGGESTION, 950, 420)]) as unknown as Ai });
    expect((await run(env, { id, isDemo: false })).source).toBe('ai');
    expect(await spent(id)).toBeCloseTo(cost(1850, 820), 3);
  });

  it('keeps the full reservation when the cost is unknown (timeout)', async () => {
    const id = await insertUser(t.db, { passwordHash: hash });
    const env = testEnv({ AI_MODEL: GRANITE.id, AI: new FakeAi([hang()]) as unknown as Ai });
    const r = await run(env, { id, isDemo: false }, 50);
    expect(r.source).toBe('template');
    expect(await spent(id)).toBeCloseTo(reservation, 3);
  });

  it('uses the smaller demo budget for demo users', async () => {
    const id = await insertUser(t.db, { demo: true });
    const r = await run(testEnv({ AI_MODEL: 'template-only' }), { id, isDemo: true });
    expect(r.neuronsRemainingToday).toBe(150);
    const env = testEnv({ AI_MODEL: GRANITE.id, AI: new FakeAi() as unknown as Ai, AI_DAILY_DEMO_NEURONS: String(reservation - 1) });
    expect((await run(env, { id, isDemo: true })).source).toBe('template'); // worst case does not fit
  });

  it('applies the global budget across all users', async () => {
    const [{ n }] = (await t.db.query<{ n: number }>("SELECT coalesce(sum(neurons), 0)::float8 AS n FROM ai_usage WHERE day = (now() AT TIME ZONE 'UTC')::date")) as [{ n: number }];
    const ai = new FakeAi([ok(VALID_SUGGESTION)]);
    const env = testEnv({ AI_MODEL: GRANITE.id, AI: ai as unknown as Ai, AI_DAILY_GLOBAL_NEURONS: String(Number(n) + reservation + 1) });
    const a = await insertUser(t.db, { passwordHash: hash });
    const b = await insertUser(t.db, { passwordHash: hash });
    expect((await run(env, { id: a, isDemo: false })).source).toBe('ai');
    // a's real cost is now charged; b's worst case would push the total over the global budget.
    expect((await run(env, { id: b, isDemo: false })).source).toBe('template');
    expect(ai.calls).toHaveLength(1);
  });

  it('falls back to a valid template after invalid output twice (both attempts are charged)', async () => {
    const id = await insertUser(t.db, { passwordHash: hash });
    const env = testEnv({ AI_MODEL: GRANITE.id, AI: new FakeAi([ok('nope', 900, 400), ok('{"name":""}', 900, 400)]) as unknown as Ai });
    const r = await run(env, { id, isDemo: false });
    expect(r.source).toBe('template');
    expect(suggestionSchema.safeParse(r.result).success).toBe(true);
    expect(await spent(id)).toBeCloseTo(cost(1800, 800), 3);
  });
});
