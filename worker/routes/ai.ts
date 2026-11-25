import { Hono, type Context } from 'hono';
import * as z from 'zod/mini';
import type { AiResponse, AiUsage, Metrics } from '../../shared/api';
import {
  analysisSchema,
  analyzeRequestSchema,
  recommendationsSchema,
  refineRequestSchema,
  suggestionSchema,
  suggestRequestSchema,
  type AiDraft,
  type Analysis,
  type Recommendations,
} from '../../shared/schemas/ai';
import { cleanRecommendations } from '../ai/clean';
import { generate, usageFor } from '../ai/service';
import { analyzeTemplate, recommendationsTemplate, refineTemplate, suggestTemplate } from '../ai/templates';
import { notFound } from '../lib/sql';
import { parseBody } from '../lib/validate';
import { allow } from '../middleware/org';
import { rateLimit } from '../middleware/rate-limit';
import { requireSession } from '../middleware/session';
import { metricsSql } from '../services/metrics';
import type { AppEnv } from '../types';

/**
 * How each operation is produced (Phase 5 decisions, Austin 2026-11-26):
 *  - suggest, recommendations: AI (granite), deterministic rules if AI is off or fails.
 *  - analyze: HYBRID. Rule checks always find the issues; AI only writes the wording.
 *  - refine: RULES ONLY. Tuned granite failed the automatic position/timing checks
 *    (stop rule: fewer than 17 of 21), see docs/FREE-TIER.md.
 */
export const OPERATION_MODE = { suggest: 'ai', recommendations: 'ai', analyze: 'hybrid', refine: 'rules' } as const;

// ---------------------------------------------------------------------------
// /api/v1/organizations/:orgId/ai/*: OWNER/ADMIN (write), as in v1. Nothing here writes data:
// every answer is a draft the user reviews and saves through the normal API.
// ---------------------------------------------------------------------------
export const aiRoutes = new Hono<AppEnv>();
aiRoutes.use('*', allow('write'));
aiRoutes.use('*', rateLimit('AI_LIMITER', (c) => `user:${c.get('session')!.user.id}`));

async function businessContext(c: Context<AppEnv>) {
  const [org] = await c.var.db.query<{ name: string; industry: string; description: string | null }>(
    'SELECT name, industry, description FROM organizations WHERE id = $1',
    [c.get('org').id],
  );
  if (!org) notFound('Workspace');
  // Same wording as v1: the model gets the profile as data, never the user's identity.
  const businessDescription = (org.description?.trim() ? `Business: ${org.name}. ${org.description.trim()}` : `Business: ${org.name}. Industry: ${org.industry}`).slice(0, 1000);
  return { industry: org.industry, businessDescription };
}

const who = (c: Context<AppEnv>) => {
  const user = c.get('session')!.user;
  return { id: user.id, isDemo: user.isDemo };
};

aiRoutes.post('/suggest-workflow', async (c) => {
  const { goal } = await parseBody(c, suggestRequestSchema);
  const business = await businessContext(c);
  return c.json(
    await generate({
      env: c.env, db: c.var.db, user: who(c), op: 'suggest',
      input: { ...business, goal },
      schema: suggestionSchema,
      template: () => suggestTemplate({ goal, industry: business.industry }),
    }),
  );
});

// Rule-based by design: no model call, no neurons.
aiRoutes.post('/refine-workflow', async (c) => {
  const { instruction, workflow } = await parseBody(c, refineRequestSchema);
  const { draft, applied } = refineTemplate({ instruction, workflow });
  const usage = await usageFor(c.env, c.var.db, who(c));
  return c.json<AiResponse<AiDraft>>({
    source: 'rules',
    notice: applied.length
      ? `Rule-based edit: ${applied.join('; ')}.`
      : 'Rule-based edit: no rule matched this instruction, so the workflow is unchanged. Try "add a review step before the last step", "remove step 2", "make the timeline 20% shorter" or "move every due date 3 days later".',
    result: draft,
    neuronsRemainingToday: usage.neuronsRemainingToday,
  });
});

/** The AI half of the hybrid analyze: wording for issues the rules already found. */
const explainSchema = z.strictObject({
  summary: z.string().check(z.trim(), z.minLength(20), z.maxLength(600)),
  notes: z
    .array(
      z.strictObject({
        issue: z.int().check(z.minimum(1), z.maximum(8)),
        explanation: z.string().check(z.trim(), z.minLength(10), z.maxLength(480)),
        recommendation: z.string().check(z.trim(), z.minLength(10), z.maxLength(480)),
      }),
    )
    .check(z.maxLength(8)),
});
type Explanation = z.infer<typeof explainSchema>;

aiRoutes.post('/analyze-workflow', async (c) => {
  const { workflow } = await parseBody(c, analyzeRequestSchema);
  const rules = analyzeTemplate(workflow);
  if (rules.issues.length === 0) {
    const usage = await usageFor(c.env, c.var.db, who(c));
    return c.json<AiResponse<Analysis>>({ source: 'rules', notice: 'The rule checks found no common issues.', result: rules, neuronsRemainingToday: usage.neuronsRemainingToday });
  }
  const business = await businessContext(c);
  const numbered = rules.issues.map((i, n) => ({ issue: n + 1, category: i.category, severity: i.severity, stepNumber: i.stepNumber ?? null, title: i.title }));
  const answer = await generate<Explanation>({
    env: c.env, db: c.var.db, user: who(c), op: 'analyze', contract: 'explain',
    input: { ...business, workflow, issues: numbered },
    schema: explainSchema,
    // Exactly one note per issue: the model may word findings, never add, drop or repeat them.
    extraCheck: (e) => e.notes.length === numbered.length && new Set(e.notes.map((n) => n.issue)).size === numbered.length && e.notes.every((n) => n.issue <= numbered.length),
    template: () => ({ summary: rules.summary, notes: rules.issues.map((i, n) => ({ issue: n + 1, explanation: i.explanation, recommendation: i.recommendation })) }),
  });
  const byIssue = new Map(answer.result.notes.map((n) => [n.issue, n]));
  const merged: Analysis = {
    summary: answer.result.summary,
    readiness: rules.readiness,
    issues: rules.issues.map((i, n) => ({ ...i, explanation: byIssue.get(n + 1)?.explanation ?? i.explanation, recommendation: byIssue.get(n + 1)?.recommendation ?? i.recommendation })),
  };
  const valid = analysisSchema.safeParse(merged);
  if (answer.source === 'ai' && valid.success) {
    return c.json<AiResponse<Analysis>>({ ...answer, notice: 'Issues found by rule checks; explanations written by AI.', result: valid.data });
  }
  return c.json<AiResponse<Analysis>>({ ...answer, source: 'rules', notice: answer.notice ?? 'Issues found by rule checks.', result: rules });
});

type RecommendationsWithEvidence = Recommendations & {
  recommendations: (Recommendations['recommendations'][number] & { evidenceValue: number })[];
};

aiRoutes.post('/business-recommendations', async (c) => {
  const [{ industry }, [row]] = await Promise.all([
    businessContext(c),
    c.var.db.query<{ metrics: Metrics }>(metricsSql, [c.get('org').id]),
  ]);
  const metrics = row!.metrics;
  const withEvidence = (r: Recommendations): RecommendationsWithEvidence => ({
    ...r,
    recommendations: r.recommendations.map((rec) => ({ ...rec, evidenceValue: metrics[rec.evidenceMetric] })),
  });

  // v1 behaviour: nothing recorded yet means nothing to analyse (no AI call, no budget used).
  if (metrics.tasksTotal === 0 && metrics.customersTotal === 0 && metrics.workflowRunsTotal === 0) {
    const usage = await usageFor(c.env, c.var.db, who(c));
    return c.json<AiResponse<RecommendationsWithEvidence>>({
      source: 'rules',
      notice: null,
      result: { summary: 'No recorded tasks, customers, or workflow runs are available for a meaningful operational review yet.', recommendations: [] },
      neuronsRemainingToday: usage.neuronsRemainingToday,
    });
  }

  const answer = await generate({
    env: c.env, db: c.var.db, user: who(c), op: 'recommendations',
    input: { industry, metrics },
    schema: recommendationsSchema,
    template: () => recommendationsTemplate(metrics),
  });
  // Post-validation in code: remove invented deadlines and filler about healthy metrics.
  return c.json<AiResponse<RecommendationsWithEvidence>>({ ...answer, result: withEvidence(cleanRecommendations(answer.result, metrics)) });
});

// ---------------------------------------------------------------------------
// /api/v1/ai/usage: the signed-in user's AI budget today
// ---------------------------------------------------------------------------
export const aiUsageRoutes = new Hono<AppEnv>();
aiUsageRoutes.get('/usage', requireSession, async (c) => {
  const user = c.get('session')!.user;
  return c.json<AiUsage>(await usageFor(c.env, c.var.db, { id: user.id, isDemo: user.isDemo }));
});
