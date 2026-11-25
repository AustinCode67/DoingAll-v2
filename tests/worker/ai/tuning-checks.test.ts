// The automatic pass/fail checks used by the prompt-tuning evaluation must judge correctly,
// otherwise the stop rule would be applied to wrong numbers. No AI calls.
import { describe, expect, it } from 'vitest';
import type { AiDraft, Analysis } from '../../../shared/schemas/ai';
import { analyzeTemplate, hardFindings, refineTemplate } from '../../../worker/ai/templates';
import { ANALYZE, checkAnalyze, checkRefine, REFINE } from '../../ai-eval/tuning-fixtures';

const [r1, r2, r3] = REFINE as [(typeof REFINE)[0], (typeof REFINE)[0], (typeof REFINE)[0]];
const step = (title: string, dueInDays: number) => ({ title, description: 'Step description.', priority: 'MEDIUM' as const, dueInDays });
const draft = (steps: AiDraft['steps']): AiDraft => ({ name: 'X', description: 'Y', steps });

describe('checkRefine', () => {
  it('passes a correct answer for each fixture', () => {
    expect(checkRefine(r1, draft([step('Discovery call', 0), step('Site measurement', 2), step('Concept mood board', 6), step('Quote and contract', 8), step('Quality check', 10), step('Kick-off meeting', 11)])).pass).toBe(true);
    expect(checkRefine(r2, draft([step('Define the role', 3), step('Publish the job post', 8), step('Interview candidates', 15), step('Reference check', 18), step('Make the offer', 23)])).pass).toBe(true);
    expect(checkRefine(r3, draft([step('Budget approval', 0), step('Collect supplier invoices', 1), step('Compare prices', 2), step('Flag late deliveries', 4), step('Approve next orders', 5)])).pass).toBe(true);
  });

  it('fails what granite did before tuning: new step first, timing unchanged', () => {
    const before = checkRefine(r1, draft([step('Quality check', 0), step('Discovery call', 0), step('Site measurement', 3), step('Concept mood board', 7), step('Quote and contract', 10), step('Kick-off meeting', 14)]));
    expect(before).toEqual({ pass: false, why: 'new step at position 1, expected 5' });
  });

  it('fails right position but timing not applied, and exact rules have no tolerance', () => {
    const noTiming = checkRefine(r1, draft([step('Discovery call', 0), step('Site measurement', 3), step('Concept mood board', 7), step('Quote and contract', 10), step('Quality check', 12), step('Kick-off meeting', 14)]));
    expect(noTiming.pass).toBe(false);
    expect(noTiming.why).toMatch(/dueInDays/);
    const offByOne = checkRefine(r2, draft([step('Define the role', 3), step('Publish the job post', 8), step('Interview candidates', 15), step('Reference check', 18), step('Make the offer', 22)]));
    expect(offByOne.pass).toBe(false);
  });

  it('fails a dropped or reordered original step, or two new steps', () => {
    expect(checkRefine(r3, draft([step('Budget approval', 0), step('Compare prices', 2), step('Collect supplier invoices', 1), step('Flag late deliveries', 4), step('Approve next orders', 5)])).why).toBe('original steps missing or reordered');
    expect(checkRefine(r3, draft([step('Budget approval', 0), step('Sign off', 0), step('Collect supplier invoices', 1), step('Compare prices', 2), step('Flag late deliveries', 4), step('Approve next orders', 5)])).why).toBe('expected 1 new step, found 2');
  });
});

describe('the rule-based refine (what production uses) on the same fixtures', () => {
  it('passes every refine fixture with the same automatic check', () => {
    for (const f of REFINE) {
      const { draft: out } = refineTemplate({ instruction: f.instruction, workflow: f.workflow });
      expect({ fixture: f.id, ...checkRefine(f, out) }).toEqual({ fixture: f.id, pass: true, why: 'position and timing correct' });
    }
  });
});

describe('hard findings (the rules half of the hybrid analyze)', () => {
  it('flag ordering, a later step due on day 0, and near-duplicate steps', () => {
    const issues = hardFindings({ name: 'W', description: 'D', steps: [
      { title: 'Send quote', description: 'Send it.', priority: 'LOW', dueInDays: 0 },
      { title: 'Book visit', description: 'Book it.', priority: 'LOW', dueInDays: 5 },
      { title: 'Measure room', description: 'Measure.', priority: 'LOW', dueInDays: 3 },
      { title: 'Send quotes.', description: 'Again.', priority: 'LOW', dueInDays: 6 },
      { title: 'Call client', description: 'Call.', priority: 'LOW', dueInDays: 6 },
      { title: 'Confirm order', description: 'Confirm.', priority: 'LOW', dueInDays: 0 },
    ] });
    expect(issues.map((i) => i.title)).toEqual(['Step 3 is due before step 2', 'Step 6 is due before step 5', 'Steps 1 and 4 look like duplicates']);
    const day0 = hardFindings({ name: 'W', description: 'D', steps: [
      { title: 'Kick off', description: 'Start.', priority: 'LOW', dueInDays: 0 },
      { title: 'Brief the team', description: 'Brief.', priority: 'LOW', dueInDays: 0 },
    ] });
    expect(day0.map((i) => i.title)).toEqual(['Step 2 is due on launch day']);
  });
});

describe('checkAnalyze', () => {
  it('passes the rule-based analysis on every fixture (it detects the ordering problem)', () => {
    for (const f of ANALYZE) expect(checkAnalyze(f, analyzeTemplate(f.workflow)).pass).toBe(true);
  });

  it('fails an analysis that misses the ordering problem (what granite did before tuning)', () => {
    const missed: Analysis = {
      summary: 'Some risks were found in this workflow review.',
      readiness: 'NEEDS_REVIEW',
      issues: [{ category: 'DEADLINE', severity: 'HIGH', stepNumber: 1, title: 'Collect supplier invoices', explanation: 'Due day 0 creates a bottleneck.', recommendation: 'Allow three to five days.' }],
    };
    expect(checkAnalyze(ANALYZE[0]!, missed).pass).toBe(false);
  });
});
