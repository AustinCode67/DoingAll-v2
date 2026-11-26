// Every API call the workspace screens make, as TanStack Query hooks.
//
// Rules (brief section 10):
// - Queries retry at most once and mutations never retry (set once in src/app/providers.tsx).
// - No polling. Data refreshes after our own changes (invalidation below) and, for runs and
//   the dashboard, when the browser tab regains focus.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AcceptInvitationResponse,
  AiResponse,
  AiUsage,
  Customer,
  CustomerPage,
  Dashboard,
  CreatedInvitation,
  Invitation,
  LaunchResult,
  Member,
  Report,
  Role,
  RunDetail,
  RunSummary,
  Page,
  Task,
  TaskPage,
  TaskStatus,
  Workflow,
  WorkflowSummary,
  Workspace,
  WorkspaceSummary,
  SessionResponse,
} from '../../../shared/api';
import type { Analysis, AiDraft, Recommendations } from '../../../shared/schemas/ai';
import type { CustomerInput, OrganizationInput, TaskInput, WorkflowInput } from '../../../shared/schemas/business';
import { api } from '../../lib/api';
import { SESSION_KEY } from '../../lib/session';

type Params = Record<string, string | number | boolean | null | undefined>;

/** "?a=1&b=2" from the non-empty values; "" when there are none. */
export function qs(params: Params): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

const base = (orgId: string) => `/api/v1/organizations/${orgId}`;
const key = (orgId: string, area: string, ...rest: unknown[]) => ['org', orgId, area, ...rest] as const;

/** Marks every cached query of the given areas stale so it reloads; resolves when the reload is done. */
function useInvalidate(orgId: string) {
  const qc = useQueryClient();
  return (...areas: string[]) => Promise.all(areas.map((area) => qc.invalidateQueries({ queryKey: ['org', orgId, area] }))).then(() => undefined);
}

// ---- Workspace, dashboard, reports -------------------------------------------------------

export const useOrgProfile = (orgId: string) => useQuery({ queryKey: key(orgId, 'profile'), queryFn: () => api<Workspace>(base(orgId)) });

export const useDashboard = (orgId: string) =>
  useQuery({ queryKey: key(orgId, 'dashboard'), queryFn: () => api<Dashboard>(`${base(orgId)}/dashboard`), refetchOnWindowFocus: true });

export const useReport = (orgId: string) => useQuery({ queryKey: key(orgId, 'reports'), queryFn: () => api<Report>(`${base(orgId)}/reports`) });

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OrganizationInput) => api<WorkspaceSummary>('/api/v1/organizations', { method: 'POST', body: input }),
    onSuccess: (workspace) => {
      // The session already lists our workspaces; add the new one instead of re-fetching it.
      qc.setQueryData<SessionResponse | null>(SESSION_KEY, (session) => (session ? { ...session, workspaces: [...session.workspaces, workspace] } : session));
    },
  });
}

export function useUpdateWorkspace(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OrganizationInput) => api<Workspace>(base(orgId), { method: 'PUT', body: input }),
    onSuccess: (workspace) => {
      qc.setQueryData(key(orgId, 'profile'), workspace);
      qc.setQueryData<SessionResponse | null>(SESSION_KEY, (session) =>
        session ? { ...session, workspaces: session.workspaces.map((w) => (w.id === orgId ? { ...w, name: workspace.name, industry: workspace.industry } : w)) } : session,
      );
    },
  });
}

// ---- Customers ---------------------------------------------------------------------------

export const useCustomers = (orgId: string, params: Params) =>
  useQuery({
    queryKey: key(orgId, 'customers', params),
    queryFn: () => api<CustomerPage>(`${base(orgId)}/customers${qs(params)}`),
    placeholderData: keepPreviousData,
  });

export function useSaveCustomer(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CustomerInput }) =>
      id ? api<Customer>(`${base(orgId)}/customers/${id}`, { method: 'PUT', body: input }) : api<Customer>(`${base(orgId)}/customers`, { method: 'POST', body: input }),
    onSuccess: () => invalidate('customers', 'dashboard', 'reports'),
  });
}

export function useDeleteCustomer(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: (id: string) => api<void>(`${base(orgId)}/customers/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidate('customers', 'dashboard', 'reports'),
  });
}

// ---- Tasks -------------------------------------------------------------------------------

export const useTasks = (orgId: string, params: Params) =>
  useQuery({
    queryKey: key(orgId, 'tasks', params),
    queryFn: () => api<TaskPage>(`${base(orgId)}/tasks${qs(params)}`),
    placeholderData: keepPreviousData,
  });

// A task change also moves numbers on the dashboard and reports, and run progress.
const TASK_AREAS = ['tasks', 'dashboard', 'reports', 'runs'] as const;

export function useSaveTask(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: TaskInput }) =>
      id ? api<Task>(`${base(orgId)}/tasks/${id}`, { method: 'PUT', body: input }) : api<Task>(`${base(orgId)}/tasks`, { method: 'POST', body: input }),
    onSuccess: () => invalidate(...TASK_AREAS),
  });
}

export function useTaskStatus(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatus }) => api<Task>(`${base(orgId)}/tasks/${id}/status`, { method: 'PATCH', body: { status } }),
    onSuccess: () => invalidate(...TASK_AREAS),
  });
}

export function useDeleteTask(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: (id: string) => api<void>(`${base(orgId)}/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidate(...TASK_AREAS),
  });
}

// ---- Workflows and runs ------------------------------------------------------------------

export const useWorkflows = (orgId: string, params: Params) =>
  useQuery({
    queryKey: key(orgId, 'workflows', 'list', params),
    queryFn: () => api<Page<WorkflowSummary>>(`${base(orgId)}/workflows${qs(params)}`),
    placeholderData: keepPreviousData,
  });

export const useWorkflow = (orgId: string, id: string | undefined) =>
  useQuery({ queryKey: key(orgId, 'workflows', 'one', id), queryFn: () => api<Workflow>(`${base(orgId)}/workflows/${id}`), enabled: Boolean(id) });

/** One-off fetch (used by AI Studio to load a saved workflow into its editor). */
export const fetchWorkflow = (orgId: string, id: string) => api<Workflow>(`${base(orgId)}/workflows/${id}`);

export function useSaveWorkflow(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: WorkflowInput }) =>
      id ? api<Workflow>(`${base(orgId)}/workflows/${id}`, { method: 'PUT', body: input }) : api<Workflow>(`${base(orgId)}/workflows`, { method: 'POST', body: input }),
    onSuccess: () => invalidate('workflows'),
  });
}

export function useDeleteWorkflow(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: (id: string) => api<void>(`${base(orgId)}/workflows/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidate('workflows'),
  });
}

export function useActivateWorkflow(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: (id: string) => api<Workflow>(`${base(orgId)}/workflows/${id}/activate`, { method: 'POST' }),
    onSuccess: () => invalidate('workflows'),
  });
}

/** `idempotencyKey` makes a repeated request (double click, retry by hand) return the same run. */
export function useLaunchWorkflow(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) =>
      api<LaunchResult>(`${base(orgId)}/workflows/${id}/launch`, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: () => invalidate('workflows', 'runs', 'tasks', 'dashboard', 'reports'),
  });
}

export const useRuns = (orgId: string, params: Params) =>
  useQuery({
    queryKey: key(orgId, 'runs', 'list', params),
    queryFn: () => api<Page<RunSummary>>(`${base(orgId)}/workflow-runs${qs(params)}`),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
  });

export const useRun = (orgId: string, runId: string | undefined) =>
  useQuery({ queryKey: key(orgId, 'runs', 'one', runId), queryFn: () => api<RunDetail>(`${base(orgId)}/workflow-runs/${runId}`), enabled: Boolean(runId), refetchOnWindowFocus: true });

// ---- Team --------------------------------------------------------------------------------

export const useMembers = (orgId: string) => useQuery({ queryKey: key(orgId, 'members'), queryFn: () => api<{ items: Member[] }>(`${base(orgId)}/members`) });

export function useChangeRole(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Exclude<Role, 'OWNER'> }) => api<Member>(`${base(orgId)}/members/${userId}/role`, { method: 'PATCH', body: { role } }),
    onSuccess: () => invalidate('members'),
  });
}

export function useRemoveMember(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: (userId: string) => api<void>(`${base(orgId)}/members/${userId}`, { method: 'DELETE' }),
    // Their tasks become unassigned, which changes tasks, dashboards and workflow steps.
    onSuccess: () => invalidate('members', 'tasks', 'workflows', 'dashboard', 'reports'),
  });
}

export const useInvitations = (orgId: string, enabled: boolean) =>
  useQuery({ queryKey: key(orgId, 'invitations'), queryFn: () => api<{ items: Invitation[] }>(`${base(orgId)}/invitations`), enabled });

export function useInvite(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: (input: { email: string; role: Exclude<Role, 'OWNER'> }) => api<CreatedInvitation>(`${base(orgId)}/invitations`, { method: 'POST', body: input }),
    onSuccess: () => invalidate('invitations'),
  });
}

export function useRevokeInvitation(orgId: string) {
  const invalidate = useInvalidate(orgId);
  return useMutation({
    mutationFn: (id: string) => api<void>(`${base(orgId)}/invitations/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidate('invitations'),
  });
}

export type { AcceptInvitationResponse };

// ---- AI Studio ---------------------------------------------------------------------------
// None of these save anything. Results are drafts the user reviews, edits and saves through the
// normal workflow API.

export const useAiUsage = () => useQuery({ queryKey: ['ai-usage'], queryFn: () => api<AiUsage>('/api/v1/ai/usage') });

function useAiMutation<V, R>(request: (variables: V) => Promise<AiResponse<R>>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: request, onSettled: () => qc.invalidateQueries({ queryKey: ['ai-usage'] }) });
}

export const useAiSuggest = (orgId: string) =>
  useAiMutation((goal: string) => api<AiResponse<AiDraft>>(`${base(orgId)}/ai/suggest-workflow`, { method: 'POST', body: { goal } }));

export const useAiRefine = (orgId: string) =>
  useAiMutation(({ instruction, workflow }: { instruction: string; workflow: AiDraft }) =>
    api<AiResponse<AiDraft>>(`${base(orgId)}/ai/refine-workflow`, { method: 'POST', body: { instruction, workflow } }),
  );

export const useAiAnalyze = (orgId: string) =>
  useAiMutation((workflow: AiDraft) => api<AiResponse<Analysis>>(`${base(orgId)}/ai/analyze-workflow`, { method: 'POST', body: { workflow } }));

export type RecommendationsResult = Omit<Recommendations, 'recommendations'> & { recommendations: (Recommendations['recommendations'][number] & { evidenceValue: number })[] };

export const useAiRecommendations = (orgId: string) =>
  useAiMutation<void, RecommendationsResult>(() => api<AiResponse<RecommendationsResult>>(`${base(orgId)}/ai/business-recommendations`, { method: 'POST' }));
