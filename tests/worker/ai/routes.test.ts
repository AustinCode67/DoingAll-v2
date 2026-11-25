import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AiResponse, AiUsage } from '../../../shared/api';
import { analysisSchema, suggestionSchema, type Analysis, type Recommendations } from '../../../shared/schemas/ai';
import { createTestApp, type TestApp } from '../support/test-app';
import { createWorld, type World } from '../support/world';
import { FakeAi, ok, VALID_SUGGESTION } from './fake-ai';

let t: TestApp;
let w: World;
const ai = new FakeAi();
beforeAll(async () => {
  t = await createTestApp();
  w = await createWorld(t);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => t.resetLimiters());

const MODEL = '@cf/ibm-granite/granite-4.0-h-micro';
const aiEnv = () => ({ ...t.env, AI_MODEL: MODEL, AI: ai as unknown as Ai });
const draft = { name: 'Onboarding', description: 'Client onboarding', steps: [{ title: 'Call', description: 'Call the client to agree goals.', priority: 'HIGH', dueInDays: 0 }] };

describe('AI routes with a model', () => {
  it('suggest-workflow returns the model draft with source "ai"', async () => {
    ai.push(ok(VALID_SUGGESTION));
    const client = t.client(aiEnv());
    client.cookies.set('da_session', w.owner.client.cookies.get('da_session')!);
    const res = await client.post(`${w.base}/ai/suggest-workflow`, { goal: 'Onboard new clients quickly' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as AiResponse<unknown>;
    expect(body).toMatchObject({ source: 'ai', notice: null, result: VALID_SUGGESTION });
    expect(body.neuronsRemainingToday).toBeCloseTo(300 - (900 * 1542 + 400 * 10158) / 1e6, 0);
    // The model saw the workspace profile and the goal, labelled as data.
    const prompt = (ai.calls.at(-1)!.input.messages as { content: string }[])[1]!.content;
    expect(prompt).toContain('Business: Acme Test Co.');
    expect(prompt).toContain('Onboard new clients quickly');
  });

  it('analyze is hybrid: rules find the issues, the AI only writes the wording', async () => {
    const twoSteps = { name: 'Supplier review', description: 'Monthly check', steps: [
      { title: 'Collect invoices', description: 'Gather all invoices from last month.', priority: 'MEDIUM', dueInDays: 5 },
      { title: 'Compare prices', description: 'Flag any increase above five percent.', priority: 'MEDIUM', dueInDays: 2 },
    ] };
    ai.push(ok({ summary: 'One ordering problem needs fixing before launch.', notes: [{ issue: 1, explanation: 'Prices are compared before the invoices arrive.', recommendation: 'Move the comparison after invoice collection.' }] }));
    const client = t.client(aiEnv());
    client.cookies.set('da_session', w.admin.client.cookies.get('da_session')!);
    const body = (await (await client.post(`${w.base}/ai/analyze-workflow`, { workflow: twoSteps })).json()) as AiResponse<Analysis>;
    expect(body).toMatchObject({ source: 'ai', notice: 'Issues found by rule checks; explanations written by AI.' });
    expect(body.result.issues.map((i) => [i.category, i.stepNumber, i.title])).toEqual([['DEADLINE', 2, 'Step 2 is due before step 1']]);
    expect(body.result.issues[0]!.explanation).toBe('Prices are compared before the invoices arrive.');
    expect(analysisSchema.safeParse(body.result).success).toBe(true);
    // The model saw only the already-found issue, never asked to find issues itself.
    expect(JSON.stringify(ai.calls.at(-1)!.input)).toContain('Step 2 is due before step 1');
  });

  it('analyze falls back to rules-only when the AI notes do not match the issues', async () => {
    const twoSteps = { name: 'Supplier review', description: 'Monthly check', steps: [
      { title: 'Collect invoices', description: 'Gather all invoices from last month.', priority: 'MEDIUM', dueInDays: 5 },
      { title: 'Compare prices', description: 'Flag any increase above five percent.', priority: 'MEDIUM', dueInDays: 2 },
    ] };
    const extraIssue = { summary: 'Two problems need fixing before launch.', notes: [{ issue: 1, explanation: 'Ordering problem here.', recommendation: 'Fix the order of steps.' }, { issue: 2, explanation: 'An invented second issue.', recommendation: 'Do something else entirely.' }] };
    ai.push(ok(extraIssue), ok({ summary: 'Short summary but no notes at all.', notes: [] }));
    const client = t.client(aiEnv());
    client.cookies.set('da_session', w.admin.client.cookies.get('da_session')!);
    const body = (await (await client.post(`${w.base}/ai/analyze-workflow`, { workflow: twoSteps })).json()) as AiResponse<Analysis>;
    expect(body.source).toBe('rules');
    expect(body.result.issues).toHaveLength(1);
    expect(analysisSchema.safeParse(body.result).success).toBe(true);
  });

  it('refine is rule-based: no model call, and the notice says what changed', async () => {
    const before = ai.calls.length;
    const client = t.client(aiEnv());
    client.cookies.set('da_session', w.owner.client.cookies.get('da_session')!);
    const res = await client.post(`${w.base}/ai/refine-workflow`, { instruction: 'Add a review step before the kick-off, and move every due date 2 days later.', workflow: {
      name: 'Onboarding', description: 'Client onboarding', steps: [
        { title: 'Discovery call', description: 'Agree goals.', priority: 'HIGH', dueInDays: 0 },
        { title: 'Kick-off', description: 'Start the work.', priority: 'MEDIUM', dueInDays: 7 },
      ] } });
    const body = (await res.json()) as AiResponse<{ steps: { title: string; dueInDays: number }[] }>;
    expect(body.source).toBe('rules');
    expect(body.notice).toBe('Rule-based edit: moved every due date 2 days later; added "Review" as step 2.');
    expect(body.result.steps.map((s) => [s.title, s.dueInDays])).toEqual([['Discovery call', 2], ['Review', 2], ['Kick-off', 9]]);
    expect(ai.calls.length).toBe(before);
  });

  it('business-recommendations adds the real metric value as evidence', async () => {
    await w.make.task({ dueDate: '2020-01-01' }); // one overdue task
    const recs: Recommendations = { summary: 'Overdue work needs attention now.', recommendations: [{ title: 'Clear overdue work', severity: 'HIGH', rationale: 'There are overdue tasks open.', action: 'Review each overdue task today.', evidenceMetric: 'tasksOverdue' }] };
    ai.push(ok(recs));
    const client = t.client(aiEnv());
    client.cookies.set('da_session', w.owner.client.cookies.get('da_session')!);
    const body = (await (await client.post(`${w.base}/ai/business-recommendations`)).json()) as AiResponse<{ recommendations: { evidenceValue: number }[] }>;
    expect(body.source).toBe('ai');
    expect(body.result.recommendations[0]!.evidenceValue).toBeGreaterThanOrEqual(1);
  });
});

describe('AI routes without a model (template-only, the current default)', () => {
  it('still return valid drafts with the calm notice', async () => {
    const res = await w.admin.client.post(`${w.base}/ai/suggest-workflow`, { goal: 'Hire a weekend shop assistant' });
    const body = (await res.json()) as AiResponse<unknown>;
    expect(body).toMatchObject({ source: 'rules', notice: 'AI is resting — showing a smart template.' });
    expect(suggestionSchema.safeParse(body.result).success).toBe(true);
  });

  it('recommendations for an empty workspace say there is nothing to review (no AI call)', async () => {
    const empty = await w.outsider.client.request('/api/v1/organizations');
    const orgId = ((await empty.json()) as { items: { id: string }[] }).items[0]!.id;
    const body = (await (await w.outsider.client.post(`/api/v1/organizations/${orgId}/ai/business-recommendations`)).json()) as AiResponse<Recommendations>;
    expect(body.result).toEqual({ summary: 'No recorded tasks, customers, or workflow runs are available for a meaningful operational review yet.', recommendations: [] });
  });

  it('are limited to 6 per minute per user', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await w.owner.client.post(`${w.base}/ai/refine-workflow`, { instruction: 'Make it faster', workflow: draft })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 429]);
  });
});

describe('GET /api/v1/ai/usage', () => {
  it('reports today’s usage, the limit and the next reset (00:00 UTC)', async () => {
    const usage = (await (await w.owner.client.request('/api/v1/ai/usage')).json()) as AiUsage;
    expect(usage).toMatchObject({ callsToday: 2, neuronBudget: 300, aiAvailable: false });
    expect(usage.neuronsUsedToday).toBeCloseTo((2 * (900 * 1542 + 400 * 10158)) / 1e6, 0); // two AI calls at the fake's token counts
    expect(usage.neuronsRemainingToday).toBeCloseTo(300 - usage.neuronsUsedToday, 1);
    expect(usage.resetsAt).toMatch(/T00:00:00\.000Z$/);
    expect(Date.parse(usage.resetsAt) - Date.now()).toBeLessThanOrEqual(24 * 3600_000);
  });

  it('shows the demo limit for demo users', async () => {
    const demo = t.client();
    await demo.post('/api/v1/demo/start');
    const usage = (await (await demo.request('/api/v1/ai/usage')).json()) as AiUsage;
    expect(usage).toMatchObject({ neuronsUsedToday: 0, neuronBudget: 150, neuronsRemainingToday: 150, callsToday: 0 });
  });
});
