// The editable shape of a workflow (all text, as typed) and its conversion to and from the API.
import type { Priority, Workflow } from '../../../shared/api';
import { aiDraftSchema, type AiDraft } from '../../../shared/schemas/ai';
import { workflowSchema, type WorkflowInput } from '../../../shared/schemas/business';
import { ApiError } from '../../lib/api';
import type { FormError } from '../../components/ui/ErrorSummary';
import { errorMessage } from '../../lib/session';

export const MAX_STEPS = 20;

export interface StepForm {
  /** Stable id for React and for field ids; not sent to the API. */
  key: string;
  title: string;
  description: string;
  priority: Priority;
  /** Kept as text so the field can be empty or half-typed. */
  dueInDays: string;
  assignedTo: string;
}

export interface WorkflowForm {
  name: string;
  description: string;
  steps: StepForm[];
}

let counter = 0;
export const newKey = () => `s${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const emptyStep = (): StepForm => ({ key: newKey(), title: '', description: '', priority: 'MEDIUM', dueInDays: '', assignedTo: '' });
export const emptyWorkflow = (): WorkflowForm => ({ name: '', description: '', steps: [emptyStep()] });

export const fromWorkflow = (w: Workflow): WorkflowForm => ({
  name: w.name,
  description: w.description ?? '',
  steps: w.steps.map((s) => ({
    key: newKey(),
    title: s.title,
    description: s.description ?? '',
    priority: s.priority,
    dueInDays: s.dueInDays === null ? '' : String(s.dueInDays),
    assignedTo: s.assignee?.id ?? '',
  })),
});

export const fromDraft = (d: AiDraft): WorkflowForm => ({
  name: d.name,
  description: d.description,
  steps: d.steps.map((s) => ({ key: newKey(), title: s.title, description: s.description, priority: s.priority, dueInDays: s.dueInDays == null ? '' : String(s.dueInDays), assignedTo: '' })),
});

// ---- Field ids -------------------------------------------------------------------------------

export const stepFieldId = (key: string, field: string) => `wf-step-${key}-${field}`;
const topFieldId = (field: 'name' | 'description') => `wf-${field}`;

const DAYS_MESSAGE = 'Use a whole number of days from 0 to 365, or leave it empty.';
const isDays = (text: string) => text.trim() === '' || (/^\d+$/.test(text.trim()) && Number(text) <= 365);

function toDays(text: string): number | null {
  return text.trim() === '' ? null : Number(text);
}

/** Errors for one path coming from a schema ("steps", 2, "title") or the server ("steps.2.title"). */
function fieldFor(form: WorkflowForm, path: readonly PropertyKey[]): string | null {
  const [head, index, field] = path;
  if (head === 'name' || head === 'description') return topFieldId(head);
  if (head === 'steps' && typeof index === 'number' && typeof field === 'string') {
    const step = form.steps[index];
    if (step) return stepFieldId(step.key, field === 'assignedTo' ? 'assignedTo' : field);
  }
  return null; // e.g. "Add at least one step." belongs to the form as a whole
}

function toErrors(form: WorkflowForm, issues: { path: readonly PropertyKey[]; message: string }[]): FormError[] {
  const errors: FormError[] = [];
  for (const issue of issues) {
    const field = fieldFor(form, issue.path);
    // One message per field (the first is the most relevant), and no repeated form-level message.
    const repeated = errors.some((e) => e.field === field && (field !== null || e.message === issue.message));
    if (!repeated) errors.push({ field, message: issue.message });
  }
  return errors;
}

/** Same rules as the API (shared zod schema), plus the whole-number check for "due in days". */
export function validateWorkflow(form: WorkflowForm): { input: WorkflowInput | null; errors: FormError[] } {
  const issues: { path: readonly PropertyKey[]; message: string }[] = [];
  form.steps.forEach((step, i) => {
    if (!isDays(step.dueInDays)) issues.push({ path: ['steps', i, 'dueInDays'], message: DAYS_MESSAGE });
  });
  const parsed = workflowSchema.safeParse({
    name: form.name,
    description: form.description.trim() || null,
    steps: form.steps.map((s) => ({
      title: s.title,
      description: s.description.trim() || null,
      priority: s.priority,
      dueInDays: isDays(s.dueInDays) ? toDays(s.dueInDays) : null,
      assignedTo: s.assignedTo || null,
    })),
  });
  if (!parsed.success) issues.push(...parsed.error.issues.map((i) => ({ path: i.path, message: i.message })));
  if (issues.length) return { input: null, errors: toErrors(form, issues) };
  return { input: parsed.success ? parsed.data : null, errors: [] };
}

/** The server's answer to a save, mapped to the same fields. */
export function workflowServerErrors(form: WorkflowForm, err: unknown): FormError[] {
  if (err instanceof ApiError && err.code === 'VALIDATION_FAILED' && err.details.length) {
    return toErrors(
      form,
      err.details.map((d) => ({ path: d.path.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part)), message: d.message })),
    );
  }
  return [{ field: null, message: errorMessage(err) }];
}

/**
 * What the AI operations accept: every description is required there (and assignees are not part
 * of the contract). Returns the errors to show when the draft is not ready to send.
 */
export function toAiDraft(form: WorkflowForm): { draft: AiDraft | null; errors: FormError[] } {
  const issues: { path: readonly PropertyKey[]; message: string }[] = [];
  // The AI contract needs text where the plain workflow form allows blanks. Say so in plain words
  // (the shared schema only says "Invalid input" for an empty string).
  const NEEDED = 'Fill this in so the assistant can use the draft.';
  if (!form.name.trim()) issues.push({ path: ['name'], message: 'Enter a workflow name.' });
  if (!form.description.trim()) issues.push({ path: ['description'], message: NEEDED });
  form.steps.forEach((step, i) => {
    if (!step.title.trim()) issues.push({ path: ['steps', i, 'title'], message: 'Enter a step title.' });
    if (!step.description.trim()) issues.push({ path: ['steps', i, 'description'], message: NEEDED });
    if (!isDays(step.dueInDays)) issues.push({ path: ['steps', i, 'dueInDays'], message: DAYS_MESSAGE });
  });
  if (issues.length) return { draft: null, errors: toErrors(form, issues) };

  // Everything is filled in; the schema now only has length limits and duplicate titles to report.
  const parsed = aiDraftSchema.safeParse({
    name: form.name,
    description: form.description,
    steps: form.steps.map((s) => ({ title: s.title, description: s.description, priority: s.priority, dueInDays: toDays(s.dueInDays) })),
  });
  if (!parsed.success) issues.push(...parsed.error.issues.map((i) => ({ path: i.path, message: i.message })));
  if (issues.length) return { draft: null, errors: toErrors(form, issues) };
  return { draft: parsed.success ? parsed.data : null, errors: [] };
}
