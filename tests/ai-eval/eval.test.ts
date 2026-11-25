// Opt-in, USES REAL NEURONS: `npm.cmd run ai:eval`.
// Compares Workers AI models on the four DoingAll operations through the exact production code
// path (attemptModel: same prompts, same strict schemas, one retry on malformed output).
// Settings (PowerShell):  $env:AI_EVAL_SUITE = "models"; $env:AI_EVAL_RUNS = "1"; $env:AI_EVAL_MODELS = "all"  (or a comma list of model ids)
// Results: test-results/ai-eval/<time>.json (ignored by git) + a summary in the console.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import type { Metrics } from '../../shared/api';
import { aiDraftSchema, analysisSchema, recommendationsSchema, suggestionSchema, type AiDraft, type AiOperation } from '../../shared/schemas/ai';
import { MODELS } from '../../worker/ai/models';
import { ATTEMPT_TIMEOUT_MS, attemptModel, type AiRunner, type Validator } from '../../worker/ai/service';

const BUSINESS = {
  industry: 'PROFESSIONAL_SERVICES',
  businessDescription: 'Business: Brightfern Studio. A fictional interior design studio in Kuala Lumpur, created for this demo.',
};
const ONBOARDING: AiDraft = {
  name: 'New client onboarding',
  description: 'From first call to project kick-off.',
  steps: [
    { title: 'Discovery call', description: 'Understand goals, budget and timeline.', priority: 'HIGH', dueInDays: 0 },
    { title: 'Site measurement', description: 'Measure the space and take reference photos.', priority: 'MEDIUM', dueInDays: 3 },
    { title: 'Concept mood board', description: 'Share two style directions for feedback.', priority: 'MEDIUM', dueInDays: 7 },
    { title: 'Quote and contract', description: 'Send the quote and contract for signature.', priority: 'HIGH', dueInDays: 10 },
    { title: 'Kick-off meeting', description: 'Agree the schedule and first milestones.', priority: 'MEDIUM', dueInDays: 14 },
  ],
};
const SUPPLIER: AiDraft = {
  name: 'Monthly supplier review',
  description: 'Keep prices, quality and delivery times in check.',
  steps: [
    { title: 'Collect supplier invoices', description: 'Gather all invoices from the past month.', priority: 'MEDIUM', dueInDays: 0 },
    { title: 'Compare prices with last month', description: 'Flag any increase above 5%.', priority: 'MEDIUM', dueInDays: 5 },
    { title: 'Flag late deliveries', description: 'List suppliers that missed agreed dates.', priority: 'HIGH', dueInDays: 3 },
    { title: 'Approve next month orders', description: 'Confirm quantities and send purchase orders.', priority: 'HIGH', dueInDays: 5 },
  ],
};
const METRICS: Metrics = {
  tasksTotal: 25, tasksDone: 14, tasksOverdue: 3, tasksInProgress: 5, tasksUnassignedOpen: 1, tasksUrgentOpen: 2,
  customersTotal: 12, customersLeads: 4, workflowRunsTotal: 2, workflowRunsIncomplete: 0, workflowRunsMissingTasks: 0,
  workflowLinkedTasksTotal: 10, workflowLinkedTasksDone: 10,
};

const OPS: Record<AiOperation, { input: Record<string, unknown>; schema: Validator<unknown>; extra?: (v: unknown) => boolean }> = {
  suggest: { input: { ...BUSINESS, goal: 'Onboard new residential clients, from first enquiry to signed contract' }, schema: suggestionSchema as Validator<unknown> },
  refine: { input: { ...BUSINESS, instruction: 'Add a quality check before the kick-off meeting and make the timeline about 20% shorter', workflow: ONBOARDING }, schema: aiDraftSchema as Validator<unknown> },
  analyze: {
    input: { ...BUSINESS, workflow: SUPPLIER },
    schema: analysisSchema as Validator<unknown>,
    extra: (r) => (r as { issues: { stepNumber?: number | null }[] }).issues.every((i) => i.stepNumber == null || i.stepNumber <= SUPPLIER.steps.length),
  },
  recommendations: { input: { industry: BUSINESS.industry, metrics: METRICS }, schema: recommendationsSchema as Validator<unknown> },
};

const runs = Number(process.env.AI_EVAL_RUNS ?? '1');
const modelArg = process.env.AI_EVAL_MODELS ?? 'all';
const models = modelArg === 'all' ? Object.keys(MODELS) : modelArg.split(',').map((m) => m.trim());
const ops = (process.env.AI_EVAL_OPS ?? 'suggest,refine,analyze,recommendations').split(',') as AiOperation[];

describe.skipIf(process.env.AI_EVAL_SUITE !== 'models')('Workers AI model evaluation (real calls)', () => {
  it(`runs ${runs} x ${ops.length} operations x ${models.length} models`, async () => {
    expect(models.filter((m) => !MODELS[m])).toEqual([]); // every requested model is known
    // Progress and results are written after EVERY call (Vitest holds console output until the
    // test ends), so a slow run can be watched and an interrupted run keeps its data.
    mkdirSync('test-results/ai-eval', { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = `test-results/ai-eval/${stamp}.json`;
    const progress = `test-results/ai-eval/${stamp}.log`;
    const say = (line: string) => appendFileSync(progress, `${new Date().toISOString()} ${line}\n`);
    say(`starting: ${runs} run(s) x ${ops.join(',')} x ${models.length} model(s)`);
    const proxy = await getPlatformProxy<Env>({ remoteBindings: true, persist: false, envFiles: [] });
    say('remote proxy ready');
    const results: Record<string, unknown>[] = [];
    try {
      for (const model of models) {
        for (const op of ops) {
          for (let run = 1; run <= runs; run++) {
            const attempts: { retry: boolean; valid: boolean; rawPreview: string }[] = [];
            const started = Date.now();
            const r = await attemptModel(proxy.env.AI as unknown as AiRunner, MODELS[model]!, op, OPS[op].input, OPS[op].schema, OPS[op].extra, ATTEMPT_TIMEOUT_MS, (a) =>
              attempts.push({ retry: a.retry, valid: a.valid, rawPreview: JSON.stringify(a.raw)?.slice(0, 600) ?? '' }),
            );
            const row = {
              model, op, run, ok: r.ok, firstTry: r.ok && r.calls === 1, reason: r.ok ? null : r.reason,
              errorCode: r.ok ? null : (r.errorCode ?? null), calls: r.calls, inputTokens: r.inputTokens, outputTokens: r.outputTokens,
              neurons: r.neurons, ms: Date.now() - started, value: r.ok ? r.value : null, attempts,
            };
            results.push(row);
            writeFileSync(file, JSON.stringify({ runs, models, ops, results }, null, 2));
            say(`${model.split('/').pop()} ${op} #${run}: ${r.ok ? (r.calls === 1 ? 'PASS' : 'PASS after retry') : `FAIL (${r.reason}${!r.ok && r.errorCode ? ` ${r.errorCode}` : ''})`} in=${r.inputTokens} out=${r.outputTokens} neurons=${r.neurons?.toFixed(2) ?? '?'} ${row.ms}ms`);
          }
        }
      }
    } finally {
      await proxy.dispose();
      const total = results.reduce((s, r) => s + ((r.neurons as number | null) ?? 0), 0);
      say(`done: ${results.length} results in ${file}; estimated neurons used: ${total.toFixed(1)}`);
    }
  });
});
