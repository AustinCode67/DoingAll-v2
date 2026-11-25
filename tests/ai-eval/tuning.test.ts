// Opt-in, USES REAL NEURONS. Prompt-tuning check for refine + analyze with AUTOMATIC pass/fail.
//   $env:AI_EVAL_SUITE = "tuning"; $env:AI_EVAL_RUNS = "7"; npm.cmd run ai:eval
// 3 fixtures per operation x AI_EVAL_RUNS. Results + progress saved after EVERY call to
// test-results/ai-eval/tuning-<time>.json / .log (ignored by git).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { aiDraftSchema, analysisSchema, type AiDraft, type Analysis } from '../../shared/schemas/ai';
import { MODELS } from '../../worker/ai/models';
import { ATTEMPT_TIMEOUT_MS, attemptModel, type AiRunner, type Validator } from '../../worker/ai/service';
import { ANALYZE, BUSINESS, checkAnalyze, checkRefine, MODEL, REFINE, type AnalyzeFixture, type RefineFixture } from './tuning-fixtures';

const runs = Number(process.env.AI_EVAL_RUNS ?? '7');

describe.skipIf(process.env.AI_EVAL_SUITE !== 'tuning')('prompt tuning check (real calls)', () => {
  it(`refine + analyze: 3 fixtures each x ${runs} runs`, async () => {
    mkdirSync('test-results/ai-eval', { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = `test-results/ai-eval/tuning-${stamp}.json`;
    const say = (line: string) => appendFileSync(`test-results/ai-eval/tuning-${stamp}.log`, `${new Date().toISOString()} ${line}\n`);
    const proxy = await getPlatformProxy<Env>({ remoteBindings: true, persist: false, envFiles: [] });
    say('remote proxy ready');
    const results: Record<string, unknown>[] = [];
    let neurons = 0;
    try {
      const jobs = [
        ...REFINE.map((f) => ({ op: 'refine' as const, f, input: { ...BUSINESS, instruction: f.instruction, workflow: f.workflow }, schema: aiDraftSchema as Validator<unknown> })),
        ...ANALYZE.map((f) => ({ op: 'analyze' as const, f, input: { ...BUSINESS, workflow: f.workflow }, schema: analysisSchema as Validator<unknown> })),
      ];
      for (const job of jobs) {
        for (let run = 1; run <= runs; run++) {
          const started = Date.now();
          const r = await attemptModel(proxy.env.AI as unknown as AiRunner, MODELS[MODEL]!, job.op, job.input, job.schema, undefined, ATTEMPT_TIMEOUT_MS);
          const verdict = !r.ok
            ? { pass: false, why: `no valid output (${r.reason})` }
            : job.op === 'refine'
              ? checkRefine(job.f as RefineFixture, r.value as AiDraft)
              : checkAnalyze(job.f as AnalyzeFixture, r.value as Analysis);
          neurons += r.neurons ?? 0;
          results.push({ op: job.op, fixture: job.f.id, run, schemaOk: r.ok, ...verdict, calls: r.calls, inputTokens: r.inputTokens, outputTokens: r.outputTokens, neurons: r.neurons, ms: Date.now() - started, value: r.ok ? r.value : null });
          writeFileSync(file, JSON.stringify({ model: MODEL, runs, results }, null, 2));
          say(`${job.op} ${job.f.id} #${run}: ${verdict.pass ? 'PASS' : 'FAIL'} (${verdict.why}) neurons=${r.neurons?.toFixed(2) ?? '?'} ${Date.now() - started}ms`);
        }
      }
    } finally {
      await proxy.dispose();
      say(`done: ${results.length} results in ${file}; estimated neurons used: ${neurons.toFixed(1)}`);
    }
    expect(results.length).toBe(6 * runs);
  });
});
