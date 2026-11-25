// The fallbacks must ALWAYS satisfy the same strict schemas as model output.
import { describe, expect, it } from 'vitest';
import { METRIC_KEYS, type Metrics } from '../../../shared/api';
import { aiDraftSchema, analysisSchema, recommendationsSchema, suggestionSchema, type AiDraft } from '../../../shared/schemas/ai';
import { INDUSTRIES } from '../../../shared/schemas/business';
import { analyzeTemplate, recommendationsTemplate, refineTemplate, suggestTemplate } from '../../../worker/ai/templates';

/** Assertion helper: fails with the offending value so a broken template is easy to see. */
const expectValid = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) => {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Template output failed the schema: ${JSON.stringify(value).slice(0, 300)}`);
  expect(result.success).toBe(true);
};

const GOALS = [
  'Onboard new interior design clients',
  'Hire a part-time bookkeeper',
  'Launch our year-end marketing campaign',
  'Restock supplies from our main supplier',
  'Handle customer complaints faster',
  'Plan a customer workshop in March',
  'Improve how we close the books every month',
  'Ünïcödé goal with émojis 🚀 and 中文',
  `${'Very long goal '.repeat(38)}end`.slice(0, 600),
];

const workflow = (n: number, opts: Partial<AiDraft['steps'][number]> = {}): AiDraft => ({
  name: `Flow with ${n} steps`,
  description: 'A test workflow.',
  steps: Array.from({ length: n }, (_, i) => ({ title: `Step ${i + 1}`, description: `Do the work for step ${i + 1}.`, priority: 'MEDIUM' as const, dueInDays: i * 2, ...opts })),
});

describe('suggestTemplate', () => {
  it('always returns a valid 3-8 step suggestion, for every goal and industry', () => {
    for (const goal of GOALS) for (const industry of INDUSTRIES) expectValid(suggestionSchema, suggestTemplate({ goal, industry }));
  });

  it('picks a fitting plan from keywords', () => {
    expect(suggestTemplate({ goal: 'Hire a part-time bookkeeper', industry: 'RETAIL' }).steps[0]!.title).toBe('Define the role');
    expect(suggestTemplate({ goal: 'Onboard new clients', industry: 'RETAIL' }).steps[0]!.title).toBe('Discovery call');
    expect(suggestTemplate({ goal: 'Reorganise the storeroom', industry: 'RETAIL' }).steps[0]!.title).toBe('Clarify the objective');
  });
});

describe('refineTemplate', () => {
  const INSTRUCTIONS = [
    'Make it faster',
    'Give us more time on each step',
    'Add a review and approval step',
    'Remove step 2',
    'Remove the last step',
    'Make this urgent',
    'Simplify it, too many steps',
    'Add a follow-up at the end',
    'Translate everything into French', // no rule matches: unchanged but still valid
  ];
  it('always returns a valid 1-20 step draft', () => {
    for (const n of [1, 2, 5, 20]) {
      for (const instruction of INSTRUCTIONS) expectValid(aiDraftSchema, refineTemplate({ instruction, workflow: workflow(n) }).draft);
    }
  });

  it('applies the requested rule', () => {
    const fast = refineTemplate({ instruction: 'Make it faster', workflow: workflow(3) });
    expect(fast.draft.steps.map((s) => s.dueInDays)).toEqual([0, 1, 3]); // 0,2,4 x 0.7
    const review = refineTemplate({ instruction: 'Add an approval step', workflow: workflow(3) });
    expect(review.draft.steps.map((s) => s.title)).toEqual(['Step 1', 'Step 2', 'Review and approve', 'Step 3']);
    const removed = refineTemplate({ instruction: 'please remove step 2', workflow: workflow(3) });
    expect(removed.draft.steps.map((s) => s.title)).toEqual(['Step 1', 'Step 3']);
    const lone = refineTemplate({ instruction: 'Remove step 1', workflow: workflow(1) });
    expect(lone.draft.steps).toHaveLength(1); // never removes the only step
    expect(refineTemplate({ instruction: 'Translate it', workflow: workflow(2) }).applied).toEqual([]);
  });

  it('keeps 20 steps at most and titles distinct', () => {
    const full = workflow(20);
    const out = refineTemplate({ instruction: 'Add a review step and a follow-up', workflow: full }).draft;
    expect(out.steps.length).toBeLessThanOrEqual(20);
    expectValid(aiDraftSchema, out);
  });
});

describe('analyzeTemplate', () => {
  it('always returns a valid report whose step numbers exist', () => {
    const cases: AiDraft[] = [
      workflow(1),
      workflow(20),
      workflow(5, { dueInDays: null }),
      workflow(5, { priority: 'URGENT' }),
      workflow(4, { description: 'x' }),
      workflow(6, { dueInDays: 3 }),
      { name: 'Backwards', description: 'Dates go back.', steps: [9, 5, 1].map((d, i) => ({ title: `S${i}`, description: 'Something to do here.', priority: 'LOW' as const, dueInDays: d })) },
    ];
    for (const wf of cases) {
      const report = analyzeTemplate(wf);
      expectValid(analysisSchema, report);
      expect(report.issues.every((i) => i.stepNumber == null || i.stepNumber <= wf.steps.length)).toBe(true);
    }
  });

  it('finds real problems', () => {
    const backwards = analyzeTemplate({ name: 'B', description: 'd', steps: [{ title: 'A', description: 'Do the first thing.', priority: 'LOW', dueInDays: 5 }, { title: 'B', description: 'Do the second thing.', priority: 'LOW', dueInDays: 1 }] });
    expect(backwards.issues.map((i) => [i.category, i.stepNumber])).toContainEqual(['DEADLINE', 2]);
    expect(analyzeTemplate(workflow(5, { priority: 'URGENT' })).issues.map((i) => i.category)).toContain('PRIORITY');
    expect(analyzeTemplate(workflow(4, { dueInDays: null })).readiness).toBe('NEEDS_REVIEW');
  });
});

describe('recommendationsTemplate', () => {
  const zero = Object.fromEntries(METRIC_KEYS.map((k) => [k, 0])) as Metrics;
  it('always returns a valid report with at most 5 distinct recommendations', () => {
    const cases: Metrics[] = [
      zero,
      { ...zero, tasksTotal: 25, tasksDone: 14, tasksOverdue: 3, tasksUrgentOpen: 2, tasksUnassignedOpen: 1, customersTotal: 12, customersLeads: 4 },
      Object.fromEntries(METRIC_KEYS.map((k) => [k, 1])) as Metrics,
      Object.fromEntries(METRIC_KEYS.map((k) => [k, 999])) as Metrics,
    ];
    for (const m of cases) expectValid(recommendationsSchema, recommendationsTemplate(m));
  });

  it('grounds each recommendation in a metric that is actually non-zero, HIGH first', () => {
    const m = { ...zero, tasksTotal: 10, tasksDone: 2, tasksOverdue: 4, customersTotal: 3, customersLeads: 3 };
    const r = recommendationsTemplate(m);
    expect(r.recommendations.map((x) => x.evidenceMetric)).toEqual(['tasksOverdue', 'customersLeads']);
    expect(r.recommendations.every((x) => m[x.evidenceMetric] > 0)).toBe(true);
    expect(recommendationsTemplate(zero).recommendations).toEqual([]);
  });
});
