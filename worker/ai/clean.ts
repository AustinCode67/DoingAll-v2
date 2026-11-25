// Post-validation for AI business recommendations (Austin, 2026-11-26). Granite sometimes added
// invented deadlines ("within the next 48 hours") that the v1 prompt forbids, and filler items
// about healthy metrics. This removes both in code, then re-checks the strict schema.
import type { MetricKey, Metrics } from '../../shared/api';
import { recommendationsSchema, titleKey, type Recommendations } from '../../shared/schemas/ai';

/** Metrics where a value above zero is a problem worth acting on. Others (e.g. tasksDone) are "healthy". */
export const PROBLEM_METRICS: readonly MetricKey[] = [
  'tasksOverdue',
  'tasksUnassignedOpen',
  'tasksUrgentOpen',
  'customersLeads',
  'workflowRunsIncomplete',
  'workflowRunsMissingTasks',
];

const NUM = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty-four|forty-eight|a|an|a few|few|several|couple of)';
const UNIT = '(?:business\\s+|working\\s+)?(?:hours?|hrs?|days?|weeks?|months?)';
const DAY = '(?:week|month|quarter|weekend|day|monday|tuesday|wednesday|thursday|friday|saturday|sunday)';

/** Invented time frames. Each pattern removes the phrase including the space before it. */
const DEADLINE_PATTERNS: RegExp[] = [
  new RegExp(`[,;]?\\s*\\b(?:within|in|over|during)\\s+(?:the\\s+)?(?:next\\s+|coming\\s+|following\\s+)?${NUM}?\\s*(?:-\\s*)?${UNIT}\\b`, 'gi'),
  new RegExp(`[,;]?\\s*\\b(?:by|before|until|no later than)\\s+(?:the\\s+)?(?:end\\s+of\\s+)?(?:(?:next|this|the)\\s+)?${DAY}\\b`, 'gi'),
  /[,;]?\s*\b(?:by|before|until)\s+(?:tomorrow|today|tonight|eod|end of (?:the )?day|close of business)\b/gi,
  /[,;]?\s*\b(?:as soon as possible|asap|today|tomorrow|this week|next week|this month|next month)\b/gi,
];

export function stripDeadlines(text: string): string {
  let out = text;
  for (const pattern of DEADLINE_PATTERNS) out = out.replace(pattern, '');
  out = out
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;])\s*([.!?])/g, '$2')
    .replace(/\(\s*\)/g, '')
    .trim();
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : out;
}

/**
 * Remove invented deadlines from every text, drop items that are filler (a healthy metric, or a
 * problem metric whose value is 0) or became too short, drop duplicate titles, and re-validate.
 */
export function cleanRecommendations(report: Recommendations, metrics: Metrics): Recommendations {
  const seen = new Set<string>();
  const recommendations = report.recommendations
    .filter((r) => PROBLEM_METRICS.includes(r.evidenceMetric) && metrics[r.evidenceMetric] > 0)
    .map((r) => ({ ...r, title: stripDeadlines(r.title), rationale: stripDeadlines(r.rationale), action: stripDeadlines(r.action) }))
    .filter((r) => r.title.length >= 5 && r.rationale.length >= 15 && r.action.length >= 12)
    .filter((r) => {
      const key = titleKey(r.title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  let summary = stripDeadlines(report.summary);
  if (summary.length < 20) summary = 'Suggestions based on your current counts. Review them before acting.';
  const cleaned = { summary, recommendations };
  const check = recommendationsSchema.safeParse(cleaned);
  return check.success ? check.data : { summary, recommendations: [] };
}
