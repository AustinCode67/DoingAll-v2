import { Hono, type Context } from 'hono';
import type { AiResponse, AiUsage, Metrics } from '../../shared/api';
import {
  aiDraftSchema,
  analysisSchema,
  analyzeRequestSchema,
  recommendationsSchema,
  refineRequestSchema,
  suggestionSchema,
  suggestRequestSchema,
  type Recommendations,
} from '../../shared/schemas/ai';
import { generate, usageFor } from '../ai/service';
import { analyzeTemplate, recommendationsTemplate, refineTemplate, suggestTemplate } from '../ai/templates';
import { notFound } from '../lib/sql';
import { parseBody } from '../lib/validate';
import { allow } from '../middleware/org';
import { rateLimit } from '../middleware/rate-limit';
import { requireSession } from '../middleware/session';
import { metricsSql } from '../services/metrics';
import type { AppEnv } from '../types';

// ---------------------------------------------------------------------------
// /api/v1/organizations/:orgId/ai/*: OWNER/ADMIN (write), as in v1. AI never writes data:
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

aiRoutes.post('/refine-workflow', async (c) => {
  const { instruction, workflow } = await parseBody(c, refineRequestSchema);
  const business = await businessContext(c);
  return c.json(
    await generate({
      env: c.env, db: c.var.db, user: who(c), op: 'refine',
      input: { ...business, instruction, workflow },
      schema: aiDraftSchema,
      template: () => refineTemplate({ instruction, workflow }).draft,
    }),
  );
});

aiRoutes.post('/analyze-workflow', async (c) => {
  const { workflow } = await parseBody(c, analyzeRequestSchema);
  const business = await businessContext(c);
  return c.json(
    await generate({
      env: c.env, db: c.var.db, user: who(c), op: 'analyze',
      input: { ...business, workflow },
      schema: analysisSchema,
      // A step number must point at a step that exists (v1 rule).
      extraCheck: (report) => report.issues.every((i) => i.stepNumber == null || i.stepNumber <= workflow.steps.length),
      template: () => analyzeTemplate(workflow),
    }),
  );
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

  // v1 behaviour: nothing recorded yet means nothing to analyse (no AI call, no quota used).
  if (metrics.tasksTotal === 0 && metrics.customersTotal === 0 && metrics.workflowRunsTotal === 0) {
    const usage = await usageFor(c.env, c.var.db, who(c));
    return c.json<AiResponse<RecommendationsWithEvidence>>({
      source: 'template',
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
  return c.json<AiResponse<RecommendationsWithEvidence>>({ ...answer, result: withEvidence(answer.result) });
});

// ---------------------------------------------------------------------------
// /api/v1/ai/usage: the signed-in user's remaining AI calls today
// ---------------------------------------------------------------------------
export const aiUsageRoutes = new Hono<AppEnv>();
aiUsageRoutes.get('/usage', requireSession, async (c) => {
  const user = c.get('session')!.user;
  return c.json<AiUsage>(await usageFor(c.env, c.var.db, { id: user.id, isDemo: user.isDemo }));
});
