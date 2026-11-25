// Types shared by the React app (src/) and the Worker (worker/).

export interface HealthResponse {
  status: 'ok';
  version: string;
}

/** Machine-readable error codes. Each maps to one HTTP status (see worker/lib/errors.ts users). */
export type ErrorCode =
  | 'VALIDATION_FAILED' // 400
  | 'UNAUTHORIZED' // 401: no valid session
  | 'INVALID_CREDENTIALS' // 401: login failed (same answer for unknown email and wrong password)
  | 'FORBIDDEN' // 403: signed in, but not allowed
  | 'ORIGIN_REJECTED' // 403: write request not from the app's own origin (CSRF protection)
  | 'CONTENT_TYPE_REJECTED' // 403: write request with a non-JSON body (CSRF protection)
  | 'NOT_FOUND' // 404 (also for workspaces you are not a member of)
  | 'EMAIL_TAKEN' // 409
  | 'CONFLICT' // 409: the request conflicts with the current state (e.g. editing an ACTIVE workflow)
  | 'LIMIT_REACHED' // 409: a free-tier storage cap was reached
  | 'INVITATION_EXPIRED' // 410
  | 'PAYLOAD_TOO_LARGE' // 413
  | 'RATE_LIMITED' // 429 (+ Retry-After)
  | 'INTERNAL_ERROR' // 500
  | 'SERVICE_UNAVAILABLE' // 503: database unavailable or waking up
  | 'DEMO_CAPACITY_REACHED'; // 503: too many live demos right now

export interface ValidationIssue {
  path: string; // e.g. "password"
  message: string;
}

/** Every API error uses this shape. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: ValidationIssue[];
    requestId: string;
  };
}

export type Role = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  isDemo: boolean;
  /** ISO time the demo (and its data) ends; null for real accounts. */
  demoExpiresAt: string | null;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  industry: string;
  role: Role;
  isDemo: boolean;
}

/** Returned by register, login, demo start and GET /auth/me. */
export interface SessionResponse {
  user: AuthUser;
  workspaces: WorkspaceSummary[];
}

export interface DemoResetResponse {
  workspaceId: string;
}

// ---------------------------------------------------------------------------
// Business API (Phase 4). Dates are ISO strings; calendar dates are "YYYY-MM-DD".
// ---------------------------------------------------------------------------

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Workspace extends WorkspaceSummary {
  description: string | null;
  demoExpiresAt: string | null;
  memberCount: number;
  createdAt: string;
}

export type CustomerStatus = 'LEAD' | 'ACTIVE' | 'INACTIVE';
export interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: CustomerStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CustomerPage extends Page<Customer> {
  statusCounts: Record<CustomerStatus, number>;
}

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export interface PersonRef {
  id: string;
  fullName: string;
  email: string;
}
export interface Task {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  isOverdue: boolean;
  assignee: PersonRef | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface TaskPage extends Page<Task> {
  statusCounts: Record<TaskStatus, number>;
}

export type WorkflowStatus = 'DRAFT' | 'ACTIVE';
export interface WorkflowStep {
  id: string;
  stepOrder: number;
  title: string;
  description: string | null;
  priority: Priority;
  dueInDays: number | null;
  assignee: PersonRef | null;
}
export interface WorkflowSummary {
  id: string;
  name: string;
  description: string | null;
  status: WorkflowStatus;
  stepCount: number;
  runCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface Workflow extends Omit<WorkflowSummary, 'stepCount'> {
  steps: WorkflowStep[];
}
export interface LaunchResult {
  runId: string;
  workflowId: string;
  tasksCreated: number;
  startedAt: string;
}

export type RunStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'NEEDS_ATTENTION';
export interface RunSummary {
  id: string;
  workflowId: string;
  workflowName: string;
  startedAt: string;
  startedBy: PersonRef | null;
  totalTasks: number;
  doneTasks: number;
  inProgressTasks: number;
  todoTasks: number;
  missingTasks: number;
  progressPercent: number;
  status: RunStatus;
}
export interface RunTask {
  stepOrder: number;
  stepTitle: string;
  task: Task | null; // null when the task was deleted ("missing")
}
export interface RunDetail {
  run: RunSummary;
  tasks: RunTask[];
}

export interface Member extends PersonRef {
  role: Role;
  joinedAt: string;
}
export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
export interface Invitation {
  id: string;
  email: string;
  role: Exclude<Role, 'OWNER'>;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
}
/** Returned once when an invitation is created: the token is never stored or shown again. */
export interface CreatedInvitation extends Invitation {
  token: string;
  inviteUrl: string;
}
export interface AcceptInvitationResponse {
  workspace: WorkspaceSummary;
}

export interface ActivityItem {
  type: 'TASK_CREATED' | 'TASK_COMPLETED' | 'CUSTOMER_ADDED' | 'RUN_STARTED';
  title: string;
  at: string;
}
export interface Dashboard {
  kpis: {
    openTasks: number;
    overdueTasks: number;
    doneLast7Days: number;
    leads: number;
    activeCustomers: number;
    runningWorkflows: number;
  };
  tasksByStatus: Record<TaskStatus, number>;
  recentActivity: ActivityItem[];
}

/** The 13 business metrics (same keys as v1 validation/ai.ts metricKeys). */
export const METRIC_KEYS = [
  'tasksTotal',
  'tasksDone',
  'tasksOverdue',
  'tasksInProgress',
  'tasksUnassignedOpen',
  'tasksUrgentOpen',
  'customersTotal',
  'customersLeads',
  'workflowRunsTotal',
  'workflowRunsIncomplete',
  'workflowRunsMissingTasks',
  'workflowLinkedTasksTotal',
  'workflowLinkedTasksDone',
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
export type Metrics = Record<MetricKey, number>;
export interface Report {
  metrics: Metrics;
  generatedAt: string;
}

// ---------------------------------------------------------------------------
// AI (Phase 5)
// ---------------------------------------------------------------------------

/**
 * Every AI-route answer. `source` says honestly who produced the result:
 *  - "ai": the model's output passed the strict schema (and the code clean-up).
 *  - "rules": deterministic rules produced it (AI off, budget used, model failed, or the
 *    operation is rule-based by design). Both satisfy the same schema.
 * The UI shows SOURCE_LABEL[source] ("AI-generated" / "Rule-based"), see shared/ai-labels.ts.
 */
export interface AiResponse<T> {
  source: 'ai' | 'rules';
  /** Short plain explanation (e.g. why rules were used, or how a hybrid result was made). */
  notice: string | null;
  result: T;
  /** Estimated Workers AI neurons the user has left today (UTC day). */
  neuronsRemainingToday: number;
}

/** Daily AI budget in neurons (estimated from tokens x published model rates, retries included). */
export interface AiUsage {
  neuronsUsedToday: number;
  neuronBudget: number;
  neuronsRemainingToday: number;
  /** AI requests made today. */
  callsToday: number;
  /** Next reset (00:00 UTC = 08:00 Malaysia time). */
  resetsAt: string;
  /** False when AI is switched off or the shared daily budget is used up (templates still work). */
  aiAvailable: boolean;
}
