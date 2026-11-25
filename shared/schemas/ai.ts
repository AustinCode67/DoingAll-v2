// AI contracts, ported from v1 cloudflare-backend/src/validation/ai.ts (same limits and rules).
// Model output must pass these STRICT schemas (unknown fields are rejected) before anyone sees it.
import * as z from 'zod/mini';
import { METRIC_KEYS } from '../api.ts';
import { PRIORITIES } from './business.ts';

/** Trimmed text with length bounds (applied after trimming). */
const text = (min: number, max: number) => z.string().check(z.trim(), z.minLength(min), z.maxLength(max));

/** Duplicate-title check: case-insensitive, whitespace-insensitive. (v1 used Python casefold.) */
export const titleKey = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const distinctTitles = (items: { title: string }[]) => new Set(items.map((i) => titleKey(i.title))).size === items.length;

export const suggestedStepSchema = z.strictObject({
  title: text(1, 180),
  description: text(1, 2000),
  priority: z.enum(PRIORITIES),
  dueInDays: z.optional(z.nullable(z.int().check(z.minimum(0), z.maximum(365)))),
});

const draft = (minSteps: number, maxSteps: number) =>
  z
    .strictObject({
      name: text(1, 150),
      description: text(1, 1000),
      steps: z.array(suggestedStepSchema).check(z.minLength(minSteps), z.maxLength(maxSteps)),
    })
    .check(z.refine((d) => distinctTitles(d.steps), { message: 'Step titles must be distinct.', path: ['steps'] }));

/** Any reviewable workflow draft (1-20 steps): refine input/output and analyze input. */
export const aiDraftSchema = draft(1, 20);
/** A fresh suggestion: 3-8 steps. */
export const suggestionSchema = draft(3, 8);

export const analysisSchema = z.strictObject({
  summary: text(20, 600),
  readiness: z.enum(['NEEDS_REVIEW', 'READY_WITH_CAVEATS']),
  issues: z
    .array(
      z.strictObject({
        category: z.enum(['MISSING_STEP', 'BOTTLENECK', 'DEADLINE', 'PRIORITY', 'CLARITY']),
        severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
        stepNumber: z.optional(z.nullable(z.int().check(z.minimum(1), z.maximum(20)))),
        title: text(5, 110),
        explanation: text(10, 480),
        recommendation: text(10, 480),
      }),
    )
    .check(z.maxLength(8)),
});

export const recommendationsSchema = z
  .strictObject({
    summary: text(20, 520),
    recommendations: z
      .array(
        z.strictObject({
          title: text(5, 110),
          severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
          rationale: text(15, 450),
          action: text(12, 450),
          evidenceMetric: z.enum(METRIC_KEYS),
        }),
      )
      .check(z.maxLength(5)),
  })
  .check(z.refine((r) => distinctTitles(r.recommendations), { message: 'Duplicate recommendations.', path: ['recommendations'] }));

// Requests from the app.
export const suggestRequestSchema = z.object({ goal: text(5, 600) });
export const refineRequestSchema = z.object({ instruction: text(5, 500), workflow: aiDraftSchema });
export const analyzeRequestSchema = z.object({ workflow: aiDraftSchema });

export type AiDraft = z.infer<typeof aiDraftSchema>;
export type AiStep = z.infer<typeof suggestedStepSchema>;
export type Analysis = z.infer<typeof analysisSchema>;
export type Recommendations = z.infer<typeof recommendationsSchema>;
export type AiOperation = 'suggest' | 'refine' | 'analyze' | 'recommendations';
