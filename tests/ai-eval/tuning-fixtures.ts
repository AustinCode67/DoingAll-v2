// Fixtures and automatic pass/fail checks for the prompt-tuning evaluation (no AI calls here).
import { titleKey, type AiDraft, type Analysis } from '../../shared/schemas/ai';


export const MODEL = '@cf/ibm-granite/granite-4.0-h-micro';
export const BUSINESS = { industry: 'PROFESSIONAL_SERVICES', businessDescription: 'Business: Brightfern Studio. A fictional interior design studio in Kuala Lumpur.' };
const wf = (name: string, steps: [string, string, number][]): AiDraft => ({
  name,
  description: `${name} for a small business.`,
  steps: steps.map(([title, description, dueInDays]) => ({ title, description, priority: 'MEDIUM', dueInDays })),
});

export interface RefineFixture {
  id: string;
  instruction: string;
  workflow: AiDraft;
  /** Index the NEW step must have, computed from the result's original-step positions. */
  expectedIndex: (originalIndex: (title: string) => number) => number;
  /** Expected dueInDays for an original step, and the allowed rounding tolerance. */
  timing: (d: number) => number;
  tolerance: number;
}

export const REFINE: RefineFixture[] = [
  {
    id: 'R1 before kick-off, 20% shorter',
    instruction: 'Add a quality check step right before the kick-off meeting, and make the whole timeline 20% shorter.',
    workflow: wf('New client onboarding', [
      ['Discovery call', 'Understand goals, budget and timeline.', 0],
      ['Site measurement', 'Measure the space and take reference photos.', 3],
      ['Concept mood board', 'Share two style directions for feedback.', 7],
      ['Quote and contract', 'Send the quote and contract for signature.', 10],
      ['Kick-off meeting', 'Agree the schedule and first milestones.', 14],
    ]),
    expectedIndex: (at) => at('Kick-off meeting') - 1,
    timing: (d) => d * 0.8,
    tolerance: 1,
  },
  {
    id: 'R2 after interview, +3 days',
    instruction: 'Insert a reference check step right after the interview step, and move every due date 3 days later.',
    workflow: wf('Hiring a shop assistant', [
      ['Define the role', 'Agree duties, hours and pay.', 0],
      ['Publish the job post', 'Post the role on two job boards.', 5],
      ['Interview candidates', 'Run short structured interviews.', 12],
      ['Make the offer', 'Send the offer and confirm the start date.', 20],
    ]),
    expectedIndex: (at) => at('Interview candidates') + 1,
    timing: (d) => d + 3,
    tolerance: 0,
  },
  {
    id: 'R3 first step, halve',
    instruction: 'Add a budget approval step as the very first step, and halve all the due days.',
    workflow: wf('Monthly supplier review', [
      ['Collect supplier invoices', 'Gather all invoices from the past month.', 2],
      ['Compare prices', 'Flag any increase above 5%.', 4],
      ['Flag late deliveries', 'List suppliers that missed agreed dates.', 8],
      ['Approve next orders', 'Confirm quantities and send purchase orders.', 10],
    ]),
    expectedIndex: () => 0,
    timing: (d) => d / 2,
    tolerance: 1,
  },
];

export function checkRefine(f: RefineFixture, out: AiDraft): { pass: boolean; why: string } {
  const originals = f.workflow.steps.map((s) => titleKey(s.title));
  const keys = out.steps.map((s) => titleKey(s.title));
  const added = keys.map((k, i) => (originals.includes(k) ? -1 : i)).filter((i) => i >= 0);
  if (added.length !== 1) return { pass: false, why: `expected 1 new step, found ${added.length}` };
  const kept = keys.filter((k) => originals.includes(k));
  if (kept.join('|') !== originals.join('|')) return { pass: false, why: 'original steps missing or reordered' };
  const at = (title: string) => keys.indexOf(titleKey(title));
  const want = f.expectedIndex(at);
  if (added[0] !== want) return { pass: false, why: `new step at position ${added[0]! + 1}, expected ${want + 1}` };
  for (const s of f.workflow.steps) {
    const got = out.steps[at(s.title)]!.dueInDays;
    const expected = f.timing(s.dueInDays ?? 0);
    if (got === null || got === undefined || Math.abs(got - expected) > f.tolerance) {
      return { pass: false, why: `"${s.title}" dueInDays ${got}, expected ${expected}${f.tolerance ? ` ±${f.tolerance}` : ''}` };
    }
  }
  return { pass: true, why: 'position and timing correct' };
}

export interface AnalyzeFixture {
  id: string;
  workflow: AiDraft;
  /** 1-based step that is due before the step before it. */
  violating: number;
}

export const ANALYZE: AnalyzeFixture[] = [
  {
    id: 'A1 supplier (step 3)',
    workflow: wf('Monthly supplier review', [
      ['Collect supplier invoices', 'Gather all invoices from the past month.', 0],
      ['Compare prices with last month', 'Flag any increase above 5%.', 5],
      ['Flag late deliveries', 'List suppliers that missed agreed dates.', 3],
      ['Approve next month orders', 'Confirm quantities and send purchase orders.', 6],
    ]),
    violating: 3,
  },
  {
    id: 'A2 event (step 4)',
    workflow: wf('Customer workshop', [
      ['Set date and venue', 'Fix the date and book the room.', 0],
      ['Invite attendees', 'Send invitations with a reply link.', 3],
      ['Prepare agenda and slides', 'Write the agenda and the slides.', 6],
      ['Print handouts', 'Print one handout per attendee.', 2],
      ['Run the workshop', 'Hold the session and collect questions.', 7],
    ]),
    violating: 4,
  },
  {
    id: 'A3 hiring (step 5)',
    workflow: wf('Hiring a designer', [
      ['Define the role', 'Agree responsibilities and salary range.', 0],
      ['Publish the job post', 'Post on two portfolio sites.', 2],
      ['Shortlist portfolios', 'Pick the five strongest portfolios.', 5],
      ['Interview the shortlist', 'Run structured interviews.', 10],
      ['Check references', 'Call two references per finalist.', 4],
      ['Make the offer', 'Send the offer and agree the start date.', 14],
    ]),
    violating: 5,
  },
];

const ORDER_WORDS = /\b(before|earlier|after|order|ordering|sequence|preced\w*|prior|ahead|sooner|out of order)\b/i;

export function checkAnalyze(f: AnalyzeFixture, out: Analysis): { pass: boolean; why: string } {
  const hit = out.issues.find(
    (i) => (i.stepNumber === f.violating || i.stepNumber === f.violating - 1) && ORDER_WORDS.test(`${i.title} ${i.explanation}`),
  );
  return hit ? { pass: true, why: `flagged at step ${hit.stepNumber} (${hit.category})` } : { pass: false, why: `issues at ${out.issues.map((i) => `${i.category}@${i.stepNumber}`).join(', ') || 'none'}` };
}

