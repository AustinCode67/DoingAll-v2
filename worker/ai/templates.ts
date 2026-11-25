// Deterministic fallbacks: used when AI is off, over its daily cap, unavailable, or returns
// invalid output twice. Built from rules and keywords; every result satisfies the same strict
// schemas as model output (tested), so the app never looks broken.
import type { Metrics } from '../../shared/api';
import { titleKey, type AiDraft, type AiStep, type Analysis, type Recommendations } from '../../shared/schemas/ai';

type Step = [title: string, description: string, priority: AiStep['priority'], dueInDays: number | null];

const PACKS: { match: RegExp; name: string; steps: Step[] }[] = [
  {
    match: /\b(onboard\w*\s+(new\s+)?(client|customer)s?|new\s+(client|customer)s?|client\s+onboarding|customer\s+onboarding|sign[- ]?up)/i,
    name: 'Client onboarding',
    steps: [
      ['Discovery call', 'Confirm goals, scope, budget and timeline with the client and record them in one place.', 'HIGH', 0],
      ['Proposal and agreement', 'Send a written proposal and get the agreement signed before any work starts.', 'HIGH', 3],
      ['Set up records and access', 'Create the customer record, a shared folder and the main communication channel.', 'MEDIUM', 5],
      ['Kick-off meeting', 'Walk through the plan, owners and first milestones with the client.', 'MEDIUM', 7],
      ['First check-in', 'Review early progress with the client and capture any change in scope.', 'LOW', 14],
    ],
  },
  {
    match: /\b(hire|hiring|recruit\w*|interview\w*|new\s+(staff|employee|hire)s?|job\s+(post|opening))/i,
    name: 'Hiring',
    steps: [
      ['Define the role', 'Agree on responsibilities, required skills and the salary range for the role.', 'HIGH', 0],
      ['Publish the job post', 'Post the role on the chosen channels with a clear way to apply.', 'MEDIUM', 2],
      ['Shortlist candidates', 'Screen applications against the role requirements and pick a shortlist.', 'MEDIUM', 9],
      ['Interview the shortlist', 'Run structured interviews and note the same criteria for every candidate.', 'HIGH', 14],
      ['Make and confirm the offer', 'Send the offer, agree the start date and confirm acceptance in writing.', 'HIGH', 18],
      ['Prepare the first week', 'Set up equipment, accounts and a simple first-week plan for the new hire.', 'MEDIUM', 25],
    ],
  },
  {
    match: /\b(campaign|marketing|launch|promot\w*|social\s+media|advert\w*|newsletter)/i,
    name: 'Campaign launch',
    steps: [
      ['Define audience and goal', 'Write down who the campaign is for and one measurable target.', 'HIGH', 0],
      ['Prepare content and assets', 'Create the copy, images and links needed for each channel.', 'MEDIUM', 5],
      ['Review and approve materials', 'Check accuracy, tone and links, then approve the final versions.', 'MEDIUM', 8],
      ['Launch on the chosen channels', 'Publish or send the campaign at the planned time.', 'HIGH', 10],
      ['Measure the results', 'Compare results with the target and note what to repeat or change.', 'LOW', 17],
    ],
  },
  {
    match: /\b(supplier|vendor|purchas\w*|procure\w*|inventory|stock|restock|order\s+(materials|supplies))/i,
    name: 'Purchasing',
    steps: [
      ['Check current stock and needs', 'List what is running low and the quantities needed for the next period.', 'HIGH', 0],
      ['Request quotes', 'Ask at least two suppliers for prices and delivery times.', 'MEDIUM', 2],
      ['Compare quotes and choose', 'Compare price, quality and delivery time, then choose a supplier.', 'MEDIUM', 5],
      ['Place the purchase order', 'Send the order with quantities, prices and the expected delivery date.', 'HIGH', 6],
      ['Receive and inspect the delivery', 'Check the delivery against the order and report any problems.', 'MEDIUM', 12],
    ],
  },
  {
    match: /\b(complaint|support|ticket|refund|issue|problem|feedback|return)s?\b/i,
    name: 'Customer issue resolution',
    steps: [
      ['Log and acknowledge the request', 'Record the request and let the customer know it was received.', 'HIGH', 0],
      ['Investigate the cause', 'Gather the details needed to understand what went wrong.', 'HIGH', 1],
      ['Agree on a resolution', 'Decide on the fix or compensation and confirm it internally.', 'MEDIUM', 2],
      ['Resolve and confirm with the customer', 'Apply the resolution and confirm with the customer that it is solved.', 'HIGH', 4],
      ['Record what was learned', 'Note the cause and any change that would prevent it next time.', 'LOW', 7],
    ],
  },
  {
    match: /\b(event|workshop|webinar|conference|seminar|open\s+day|launch\s+party)/i,
    name: 'Event planning',
    steps: [
      ['Set date, venue and budget', 'Fix the date, book the venue or platform and agree the budget.', 'HIGH', 0],
      ['Invite attendees', 'Send invitations with the date, place and a simple way to reply.', 'MEDIUM', 3],
      ['Prepare agenda and materials', 'Write the agenda and prepare slides, handouts or equipment.', 'MEDIUM', 7],
      ['Run final checks', 'Confirm attendance, equipment and roles the day before.', 'HIGH', 13],
      ['Hold the event', 'Run the event to the agenda and note questions to follow up.', 'HIGH', 14],
      ['Send a follow-up', 'Thank attendees and share materials or next steps.', 'LOW', 16],
    ],
  },
];

const GENERIC: Step[] = [
  ['Clarify the objective', 'Write down what success looks like and how it will be measured.', 'HIGH', 0],
  ['Gather information and owners', 'Collect what is needed and agree who owns each part.', 'MEDIUM', 2],
  ['Draft the plan', 'Break the work into concrete tasks with realistic dates.', 'MEDIUM', 5],
  ['Review the plan with the team', 'Check the plan for gaps and agree on any changes.', 'MEDIUM', 7],
  ['Carry out the plan', 'Work through the tasks and track progress against the dates.', 'HIGH', 10],
  ['Review results and follow up', 'Compare the outcome with the objective and record next steps.', 'LOW', 17],
];

const INDUSTRY_LABEL: Record<string, string> = {
  RETAIL: 'retail',
  IT_TECHNOLOGY: 'IT and technology',
  PROFESSIONAL_SERVICES: 'professional services',
  MARKETING: 'marketing',
  MANUFACTURING: 'manufacturing',
  LOGISTICS: 'logistics',
  HEALTHCARE: 'healthcare',
  FOOD_BEVERAGE: 'food and beverage',
  EDUCATION: 'education',
  OTHER: 'your business',
};

const clip = (value: string, max: number) => (value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`);
const toSteps = (steps: Step[]): AiStep[] => steps.map(([title, description, priority, dueInDays]) => ({ title, description, priority, dueInDays }));

export function suggestTemplate(input: { goal: string; industry: string }): AiDraft {
  const goal = input.goal.trim().replace(/\s+/g, ' ');
  const pack = PACKS.find((p) => p.match.test(goal));
  const industry = INDUSTRY_LABEL[input.industry] ?? 'your business';
  const name = clip(goal.charAt(0).toUpperCase() + goal.slice(1), 150);
  return {
    name,
    description: clip(
      `${pack ? `${pack.name} starter plan` : 'Starter plan'} for "${clip(goal, 200)}" in ${industry}. Review and adjust each step before saving.`,
      1000,
    ),
    steps: toSteps(pack ? pack.steps : GENERIC),
  };
}

/** Keep titles distinct (case-insensitive) and the step count within 1-20. */
function tidy(steps: AiStep[]): AiStep[] {
  const seen = new Set<string>();
  const out: AiStep[] = [];
  for (const step of steps.slice(0, 20)) {
    let title = step.title;
    for (let n = 2; seen.has(titleKey(title)); n++) title = clip(`${step.title} (${n})`, 180);
    seen.add(titleKey(title));
    out.push({ ...step, title });
  }
  return out;
}

const RAISE: Record<AiStep['priority'], AiStep['priority']> = { LOW: 'MEDIUM', MEDIUM: 'HIGH', HIGH: 'URGENT', URGENT: 'URGENT' };

const clampDays = (d: number) => Math.min(365, Math.max(0, Math.round(d)));
const mapDays = (steps: AiStep[], fn: (d: number) => number) => steps.map((s) => ({ ...s, dueInDays: s.dueInDays === null || s.dueInDays === undefined ? null : clampDays(fn(s.dueInDays)) }));
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Index of the step an instruction refers to ("the interview step" -> "Interview candidates"). */
function findStep(steps: AiStep[], phrase: string): number {
  const words = phrase.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
  if (words.length === 0) return -1;
  const titles = steps.map((s) => s.title.toLowerCase());
  const all = titles.findIndex((t) => words.every((w) => t.includes(w)));
  return all !== -1 ? all : titles.findIndex((t) => words.some((w) => t.includes(w)));
}

export function refineTemplate(input: { instruction: string; workflow: AiDraft }): { draft: AiDraft; applied: string[] } {
  const raw = input.instruction;
  const ask = raw.toLowerCase();
  let steps: AiStep[] = input.workflow.steps.map((s) => ({ ...s, dueInDays: s.dueInDays ?? null }));
  const applied: string[] = [];
  const lastDue = () => Math.max(0, ...steps.map((s) => s.dueInDays ?? 0));

  // 1. Timing: exact numeric rules first, then the general "faster"/"more time" fallback.
  const pct = /(\d{1,3})\s*(?:%|percent)\s*(shorter|faster|quicker|sooner|less|longer|slower|more)/.exec(ask);
  const days = /(\d{1,3})\s+days?\s+(later|longer|earlier|sooner)/.exec(ask);
  if (pct) {
    const p = Number(pct[1]) / 100;
    const shorter = /shorter|faster|quicker|sooner|less/.test(pct[2]!);
    steps = mapDays(steps, (d) => d * (shorter ? 1 - p : 1 + p));
    applied.push(`made every due date ${pct[1]}% ${shorter ? 'earlier' : 'later'}`);
  } else if (days) {
    const n = Number(days[1]);
    const later = days[2] === 'later' || days[2] === 'longer';
    steps = mapDays(steps, (d) => d + (later ? n : -n));
    applied.push(`moved every due date ${n} day${n === 1 ? '' : 's'} ${later ? 'later' : 'earlier'}`);
  } else if (/\b(halve|half)\b/.test(ask)) {
    steps = mapDays(steps, (d) => d / 2);
    applied.push('halved every due date');
  } else if (/\bdouble\b/.test(ask)) {
    steps = mapDays(steps, (d) => d * 2);
    applied.push('doubled every due date');
  } else if (/\b(faster|quicker|shorter|speed|sooner|tighter|tight|asap|rush)\b/.test(ask)) {
    steps = mapDays(steps, (d) => d * 0.7);
    applied.push('shortened the due dates by about 30%');
  } else if (/\b(more time|slower|longer|extend|relax|less rushed)\b/.test(ask)) {
    steps = mapDays(steps, (d) => d * 1.3);
    applied.push('extended the due dates by about 30%');
  }

  // 2. Removing steps.
  const removeN = /\b(remove|delete|drop)\s+step\s+(\d{1,2})\b/.exec(ask);
  if (removeN && steps.length > 1) {
    const index = Number(removeN[2]) - 1;
    if (index >= 0 && index < steps.length) {
      steps.splice(index, 1);
      applied.push(`removed step ${index + 1}`);
    }
  } else if (/\b(remove|delete|drop)\s+(the\s+)?(last|final)\s+step\b/.test(ask) && steps.length > 1) {
    steps.pop();
    applied.push('removed the last step');
  }

  // 3. Adding a step at a stated position ("add a X step before/after Y", "as the first step", "at the end").
  // String.raw keeps the backslashes: in a plain string or template, "\s" silently becomes "s".
  const add = String.raw`(?:add|insert|include)\s+(?:an?\s+|the\s+|one\s+)?(?:new\s+)?(.{2,60}?)\s+step`;
  const relative = new RegExp(String.raw`${add}\s+(?:(?:right|just|immediately|directly)\s+)?(before|after)\s+(?:the\s+)?(.{2,60}?)(?:\s+step)?(?=\s*(?:[,.;!]|\band\b|$))`, 'i').exec(raw);
  const first = new RegExp(String.raw`${add}\s+(?:as\s+the\s+(?:very\s+)?first\s+step|at\s+the\s+(?:very\s+)?(?:start|beginning))`, 'i').exec(raw);
  const last = new RegExp(String.raw`${add}\s+(?:as\s+the\s+(?:very\s+)?(?:last|final)\s+step|at\s+the\s+(?:very\s+)?end)`, 'i').exec(raw);
  let inserted = false;
  if (steps.length < 20 && (relative || first || last)) {
    const match = (relative ?? first ?? last)!;
    const phrase = match[1]!.trim().replace(/\s+/g, ' ');
    let at = -1;
    if (relative) {
      const target = findStep(steps, relative[3]!);
      if (target !== -1) at = relative[2]!.toLowerCase() === 'before' ? target : target + 1;
    } else {
      at = first ? 0 : steps.length;
    }
    if (at !== -1) {
      const prev = steps[at - 1]?.dueInDays ?? null;
      const next = steps[at]?.dueInDays ?? null;
      steps.splice(at, 0, {
        title: clip(capitalize(phrase), 180),
        description: clip(`Complete the ${phrase.toLowerCase()} before moving on to the next step.`, 2000),
        priority: 'MEDIUM',
        dueInDays: prev ?? (next === null ? null : 0),
      });
      applied.push(`added "${capitalize(phrase)}" as step ${at + 1}`);
      inserted = true;
    }
  }

  // 4. Common additions, only when no positioned step was requested.
  if (!inserted && /\b(review|approv\w*|sign[- ]?off|quality check)\b/.test(ask) && !steps.some((s) => /review|approv|sign[- ]?off/i.test(s.title)) && steps.length < 20) {
    const at = Math.max(steps.length - 1, 0);
    const before = steps[at - 1]?.dueInDays ?? 0;
    steps.splice(at, 0, { title: 'Review and approve', description: 'Check the work so far against the goal and approve it before the final step.', priority: 'MEDIUM', dueInDays: Math.min(365, before + 1) });
    applied.push('added a review and approval step');
  }
  if (!inserted && /\b(follow[- ]?up)\b/.test(ask) && !steps.some((s) => /follow[- ]?up/i.test(s.title)) && steps.length < 20) {
    steps.push({ title: 'Follow up', description: 'Contact the people involved to confirm the outcome and agree next steps.', priority: 'LOW', dueInDays: Math.min(365, lastDue() + 3) });
    applied.push('added a follow-up step');
  }

  // 5. Priority and simplification.
  if (/\b(urgent|high priority|prioriti[sz]e|important)\b/.test(ask)) {
    steps = steps.map((s, i) => (i < Math.ceil(steps.length / 2) ? { ...s, priority: RAISE[s.priority] } : s));
    applied.push('raised the priority of the first half of the steps');
  }
  if (/\b(simplif\w*|fewer steps|less steps|too many steps|streamline)\b/.test(ask) && steps.length > 3) {
    const keep = Math.max(3, Math.ceil(steps.length * 0.6));
    steps = [...steps.slice(0, keep - 1), steps[steps.length - 1]!];
    applied.push(`kept the ${keep} most essential steps`);
  }
  return { draft: { name: input.workflow.name, description: input.workflow.description, steps: tidy(steps) }, applied };
}

/** Looser than titleKey: ignores punctuation and a plural "s", to catch near-duplicate steps. */
const looseKey = (title: string) => titleKey(title).replace(/[^\p{L}\p{N} ]/gu, '').replace(/s\b/g, '').replace(/\s+/g, ' ').trim();

/**
 * HARD findings: objective checks that are always correct. In the hybrid analyze these are the
 * issues; the model only words them.
 */
export function hardFindings(workflow: AiDraft): Analysis['issues'] {
  const steps = workflow.steps;
  const issues: Analysis['issues'] = [];
  const dated = steps.filter((s) => s.dueInDays !== null && s.dueInDays !== undefined);
  if (dated.length === 0) {
    issues.push({ category: 'DEADLINE', severity: 'MEDIUM', stepNumber: null, title: 'No due dates are set', explanation: 'None of the steps has a due date, so nobody can tell whether the workflow is on time.', recommendation: 'Give each step a due-in-days value relative to the launch date.' });
  }
  // Ordering: a step due earlier than the step before it.
  const ordering = new Set<number>();
  steps.forEach((s, i) => {
    const prev = steps[i - 1]?.dueInDays;
    if (i > 0 && prev !== null && prev !== undefined && s.dueInDays !== null && s.dueInDays !== undefined && s.dueInDays < prev) {
      ordering.add(i);
      issues.push({ category: 'DEADLINE', severity: 'MEDIUM', stepNumber: i + 1, title: `Step ${i + 1} is due before step ${i}`, explanation: `"${clip(s.title, 80)}" is due on day ${s.dueInDays}, earlier than the step before it (day ${prev}).`, recommendation: 'Reorder the steps or adjust the due dates so they follow the order of the work.' });
    }
  });
  // Due day 0 on a later step: it is due on launch day, before or together with earlier work.
  steps.forEach((s, i) => {
    if (i > 0 && s.dueInDays === 0 && !ordering.has(i)) {
      issues.push({ category: 'DEADLINE', severity: 'LOW', stepNumber: i + 1, title: `Step ${i + 1} is due on launch day`, explanation: `"${clip(s.title, 80)}" is due on day 0, the same day the workflow starts, which leaves no time for the steps before it.`, recommendation: 'Give this step a due day after the steps it depends on.' });
    }
  });
  // Near-duplicate steps.
  const seen = new Map<string, number>();
  steps.forEach((s, i) => {
    const key = looseKey(s.title);
    const first = seen.get(key);
    if (first !== undefined) {
      issues.push({ category: 'CLARITY', severity: 'MEDIUM', stepNumber: i + 1, title: `Steps ${first + 1} and ${i + 1} look like duplicates`, explanation: `"${clip(steps[first]!.title, 70)}" and "${clip(s.title, 70)}" appear to describe the same work.`, recommendation: 'Merge the two steps or make each title say what is different about it.' });
    } else {
      seen.set(key, i);
    }
  });
  return issues;
}

export function analyzeTemplate(workflow: AiDraft): Analysis {
  const steps = workflow.steps;
  const issues: Analysis['issues'] = hardFindings(workflow); // hard findings always come first
  const high = steps.filter((s) => s.priority === 'HIGH' || s.priority === 'URGENT').length;
  if (steps.length >= 3 && high / steps.length > 0.6) {
    issues.push({ category: 'PRIORITY', severity: 'MEDIUM', stepNumber: null, title: 'Most steps are marked high priority', explanation: `${high} of ${steps.length} steps are HIGH or URGENT, which makes it hard to see what really comes first.`, recommendation: 'Keep HIGH or URGENT for the few steps that block everything else.' });
  }
  let vague = 0;
  steps.forEach((s, i) => {
    if (s.description.trim().length < 20 && vague < 3 && issues.length < 8) {
      vague++;
      issues.push({ category: 'CLARITY', severity: 'LOW', stepNumber: i + 1, title: `Step ${i + 1} needs a clearer description`, explanation: 'The description is very short, so the expected result of this step is unclear.', recommendation: 'Describe the concrete outcome or deliverable that marks this step as done.' });
    }
  });
  if (steps.length >= 4 && !steps.some((s) => /review|approv|check|sign[- ]?off|confirm/i.test(`${s.title} ${s.description}`))) {
    issues.push({ category: 'MISSING_STEP', severity: 'MEDIUM', stepNumber: null, title: 'No review or approval step', explanation: 'Nothing in the workflow checks the work before it is finished.', recommendation: 'Add a short review or approval step before the final step.' });
  }
  const byDay = new Map<number, number[]>();
  steps.forEach((s, i) => {
    if (s.dueInDays !== null && s.dueInDays !== undefined) byDay.set(s.dueInDays, [...(byDay.get(s.dueInDays) ?? []), i + 1]);
  });
  const crowded = [...byDay.entries()].find(([, idx]) => idx.length >= 3);
  if (crowded) {
    issues.push({ category: 'BOTTLENECK', severity: 'LOW', stepNumber: crowded[1][0]!, title: 'Several steps are due on the same day', explanation: `Steps ${crowded[1].join(', ')} are all due on day ${crowded[0]}, which may overload whoever owns them.`, recommendation: 'Spread these steps over a few days or confirm they can run in parallel.' });
  }
  const capped = issues.slice(0, 8);
  const serious = capped.filter((i) => i.severity !== 'LOW').length;
  return {
    summary: capped.length
      ? `Rule-based review of "${clip(workflow.name, 120)}": ${capped.length} possible issue${capped.length === 1 ? '' : 's'} found. Review them before activating.`
      : `Rule-based review of "${clip(workflow.name, 120)}": no common issues were found. A human review is still recommended.`,
    readiness: serious > 0 ? 'NEEDS_REVIEW' : 'READY_WITH_CAVEATS',
    issues: capped,
  };
}

export function recommendationsTemplate(m: Metrics): Recommendations {
  const open = m.tasksTotal - m.tasksDone;
  const recs: Recommendations['recommendations'] = [];
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (m.tasksUrgentOpen > 0) {
    recs.push({ title: 'Focus on urgent work first', severity: 'HIGH', rationale: `${plural(m.tasksUrgentOpen, 'urgent task')} ${m.tasksUrgentOpen === 1 ? 'is' : 'are'} still open.`, action: 'Confirm an owner and the next step for every urgent task before starting new work.', evidenceMetric: 'tasksUrgentOpen' });
  }
  if (m.tasksOverdue > 0) {
    recs.push({ title: 'Clear the overdue tasks', severity: m.tasksOverdue >= 3 || m.tasksOverdue * 5 >= open ? 'HIGH' : 'MEDIUM', rationale: `${plural(m.tasksOverdue, 'open task')} ${m.tasksOverdue === 1 ? 'is' : 'are'} past the due date.`, action: 'Review each overdue task: finish it, reassign it, or agree a realistic new due date.', evidenceMetric: 'tasksOverdue' });
  }
  if (m.tasksUnassignedOpen > 0) {
    recs.push({ title: 'Give every open task an owner', severity: 'MEDIUM', rationale: `${plural(m.tasksUnassignedOpen, 'open task')} ${m.tasksUnassignedOpen === 1 ? 'has' : 'have'} no assignee, so nobody is clearly responsible.`, action: 'Assign each unassigned task during the next team check-in.', evidenceMetric: 'tasksUnassignedOpen' });
  }
  if (m.workflowRunsMissingTasks > 0) {
    recs.push({ title: 'Repair incomplete workflow runs', severity: 'MEDIUM', rationale: `${plural(m.workflowRunsMissingTasks, 'workflow run')} ${m.workflowRunsMissingTasks === 1 ? 'has' : 'have'} a step whose task was deleted.`, action: 'Open each affected run and recreate or close the missing step.', evidenceMetric: 'workflowRunsMissingTasks' });
  }
  if (m.customersLeads > 0) {
    recs.push({ title: 'Follow up with open leads', severity: 'MEDIUM', rationale: `${plural(m.customersLeads, 'customer')} ${m.customersLeads === 1 ? 'is' : 'are'} still marked as a lead.`, action: 'Schedule a follow-up for each lead and update their status after contact.', evidenceMetric: 'customersLeads' });
  }
  if (m.workflowRunsIncomplete > 0) {
    recs.push({ title: 'Keep running workflows moving', severity: 'LOW', rationale: `${plural(m.workflowRunsIncomplete, 'workflow run')} still ${m.workflowRunsIncomplete === 1 ? 'has' : 'have'} open tasks.`, action: 'Check progress on each running workflow and unblock its next step.', evidenceMetric: 'workflowRunsIncomplete' });
  }
  const order = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
  const top = recs.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 5);
  return {
    summary: top.length
      ? `Suggestions from your current counts (${plural(m.tasksTotal, 'task')}, ${plural(m.customersTotal, 'customer')}, ${plural(m.workflowRunsTotal, 'workflow run')}). Review them before acting.`
      : 'Your current counts show no urgent, overdue or unassigned work and no open leads. Nothing needs attention right now.',
    recommendations: top,
  };
}
