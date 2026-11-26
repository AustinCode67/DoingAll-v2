// Display text and badge colours for the API's enum values. Colour is never the only signal:
// every badge also carries its text.
import type { CustomerStatus, InvitationStatus, MetricKey, Priority, Role, RunStatus, TaskStatus, WorkflowStatus } from '../../shared/api';
import type { BadgeTone } from '../components/ui/Display';

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = { TODO: 'To do', IN_PROGRESS: 'In progress', DONE: 'Done' };
export const TASK_STATUS_TONE: Record<TaskStatus, BadgeTone> = { TODO: 'neutral', IN_PROGRESS: 'info', DONE: 'success' };

export const PRIORITY_LABEL: Record<Priority, string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' };
export const PRIORITY_TONE: Record<Priority, BadgeTone> = { LOW: 'neutral', MEDIUM: 'info', HIGH: 'warning', URGENT: 'danger' };

export const CUSTOMER_STATUS_LABEL: Record<CustomerStatus, string> = { LEAD: 'Lead', ACTIVE: 'Active', INACTIVE: 'Inactive' };
export const CUSTOMER_STATUS_TONE: Record<CustomerStatus, BadgeTone> = { LEAD: 'violet', ACTIVE: 'success', INACTIVE: 'neutral' };

export const WORKFLOW_STATUS_LABEL: Record<WorkflowStatus, string> = { DRAFT: 'Draft', ACTIVE: 'Active' };
export const WORKFLOW_STATUS_TONE: Record<WorkflowStatus, BadgeTone> = { DRAFT: 'neutral', ACTIVE: 'success' };

export const RUN_STATUS_LABEL: Record<RunStatus, string> = { NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', NEEDS_ATTENTION: 'Needs attention' };
export const RUN_STATUS_TONE: Record<RunStatus, BadgeTone> = { NOT_STARTED: 'neutral', IN_PROGRESS: 'info', COMPLETED: 'success', NEEDS_ATTENTION: 'danger' };

export const ROLE_LABEL: Record<Role, string> = { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: 'Member' };
export const ROLE_TONE: Record<Role, BadgeTone> = { OWNER: 'violet', ADMIN: 'info', MEMBER: 'neutral' };

export const INVITATION_STATUS_LABEL: Record<InvitationStatus, string> = { PENDING: 'Pending', ACCEPTED: 'Accepted', REVOKED: 'Revoked', EXPIRED: 'Expired' };
export const INVITATION_STATUS_TONE: Record<InvitationStatus, BadgeTone> = { PENDING: 'info', ACCEPTED: 'success', REVOKED: 'neutral', EXPIRED: 'warning' };

export const SEVERITY_LABEL = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' } as const;
export const SEVERITY_TONE: Record<keyof typeof SEVERITY_LABEL, BadgeTone> = { LOW: 'neutral', MEDIUM: 'warning', HIGH: 'danger' };

export const INDUSTRY_LABEL: Record<string, string> = {
  RETAIL: 'Retail',
  IT_TECHNOLOGY: 'IT & technology',
  PROFESSIONAL_SERVICES: 'Professional services',
  MARKETING: 'Marketing',
  MANUFACTURING: 'Manufacturing',
  LOGISTICS: 'Logistics',
  HEALTHCARE: 'Healthcare',
  FOOD_BEVERAGE: 'Food & beverage',
  EDUCATION: 'Education',
  OTHER: 'Other',
};

export const METRIC_LABEL: Record<MetricKey, string> = {
  tasksTotal: 'Tasks in total',
  tasksDone: 'Tasks done',
  tasksOverdue: 'Tasks overdue',
  tasksInProgress: 'Tasks in progress',
  tasksUnassignedOpen: 'Open tasks with no assignee',
  tasksUrgentOpen: 'Urgent open tasks',
  customersTotal: 'Customers in total',
  customersLeads: 'Customers who are leads',
  workflowRunsTotal: 'Workflow runs in total',
  workflowRunsIncomplete: 'Workflow runs not finished',
  workflowRunsMissingTasks: 'Workflow runs with a deleted task',
  workflowLinkedTasksTotal: 'Tasks created by workflows',
  workflowLinkedTasksDone: 'Workflow tasks done',
};
