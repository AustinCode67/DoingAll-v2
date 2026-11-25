// Input rules for the business API, shared by the Worker and the forms. Lengths match the
// database columns, so a valid request can never fail on a column size.
import * as z from 'zod/mini';
import { emailSchema } from './auth';

export const INDUSTRIES = [
  'RETAIL',
  'IT_TECHNOLOGY',
  'PROFESSIONAL_SERVICES',
  'MARKETING',
  'MANUFACTURING',
  'LOGISTICS',
  'HEALTHCARE',
  'FOOD_BEVERAGE',
  'EDUCATION',
  'OTHER',
] as const; // same list as v1 WorkspacePage

export const CUSTOMER_STATUSES = ['LEAD', 'ACTIVE', 'INACTIVE'] as const;
export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE'] as const;
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const INVITE_ROLES = ['ADMIN', 'MEMBER'] as const;

const required = (max: number, label: string) =>
  z.string().check(z.trim(), z.minLength(1, `Enter ${label}.`), z.maxLength(max, `Use at most ${max} characters.`));

/** Optional text: missing, null or blank all mean "no value" (stored as NULL by the API). */
const optionalText = (max: number) =>
  z.optional(z.nullable(z.string().check(z.trim(), z.maxLength(max, `Use at most ${max} characters.`))));

const uuid = z.uuid('Invalid id.');

export const organizationSchema = z.object({
  name: required(150, 'a workspace name'),
  industry: z.enum(INDUSTRIES, 'Choose an industry.'),
  description: optionalText(500),
});

export const customerSchema = z.object({
  name: required(160, 'a name'),
  email: z.optional(z.nullable(z.union([z.literal(''), emailSchema]))),
  phone: optionalText(40),
  status: z.enum(CUSTOMER_STATUSES, 'Choose a status.'),
  notes: optionalText(1000),
});

export const taskSchema = z.object({
  title: required(180, 'a title'),
  description: optionalText(2000),
  status: z.enum(TASK_STATUSES, 'Choose a status.'),
  priority: z.enum(PRIORITIES, 'Choose a priority.'),
  dueDate: z.optional(z.nullable(z.iso.date('Use a date like 2026-12-31.'))),
  assignedTo: z.optional(z.nullable(uuid)),
});

export const taskStatusSchema = z.object({ status: z.enum(TASK_STATUSES, 'Choose a status.') });

export const workflowStepSchema = z.object({
  title: required(180, 'a step title'),
  description: optionalText(2000),
  priority: z.enum(PRIORITIES, 'Choose a priority.'),
  dueInDays: z.optional(z.nullable(z.int().check(z.minimum(0, 'Use 0 or more days.'), z.maximum(365, 'Use at most 365 days.')))),
  assignedTo: z.optional(z.nullable(uuid)),
});

export const workflowSchema = z.object({
  name: required(150, 'a workflow name'),
  description: optionalText(1000),
  steps: z.array(workflowStepSchema).check(z.minLength(1, 'Add at least one step.'), z.maxLength(20, 'Use at most 20 steps.')),
});

export const roleSchema = z.object({ role: z.enum(INVITE_ROLES, 'Choose ADMIN or MEMBER.') });

export const invitationSchema = z.object({ email: emailSchema, role: z.enum(INVITE_ROLES, 'Choose ADMIN or MEMBER.') });

export const acceptInvitationSchema = z.object({
  token: z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/, 'This invitation link is not valid.')),
});

export type OrganizationInput = z.infer<typeof organizationSchema>;
export type CustomerInput = z.infer<typeof customerSchema>;
export type TaskInput = z.infer<typeof taskSchema>;
export type WorkflowInput = z.infer<typeof workflowSchema>;
