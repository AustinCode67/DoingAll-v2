import { Hono } from 'hono';
import type { Dashboard, Report, Workspace, WorkspaceSummary } from '../../shared/api';
import { organizationSchema } from '../../shared/schemas/business';
import { WORKSPACES_SQL } from '../auth/sql';
import { parseBody } from '../lib/validate';
import { textOrNull } from '../lib/query';
import { CAPS, limitReached, notFound, TODAY } from '../lib/sql';
import { allow, requireMembership } from '../middleware/org';
import { requireSession } from '../middleware/session';
import { metricsSql } from '../services/metrics';
import type { AppEnv } from '../types';
import { aiRoutes } from './ai';
import { customerRoutes } from './customers';
import { runRoutes } from './runs';
import { taskRoutes } from './tasks';
import { invitationRoutes, memberRoutes } from './team';
import { workflowRoutes } from './workflows';

// ---------------------------------------------------------------------------
// /api/v1/organizations: your workspaces
// ---------------------------------------------------------------------------
export const organizationRoutes = new Hono<AppEnv>();
organizationRoutes.use('*', requireSession);

organizationRoutes.get('/', async (c) => {
  const [row] = await c.var.db.query<{ workspaces: WorkspaceSummary[] }>(WORKSPACES_SQL, [c.get('session')!.user.id]);
  return c.json({ items: row?.workspaces ?? [] });
});

// The creator becomes OWNER in the same statement. A demo user's workspace is a demo
// workspace with the same expiry (the database enforces that demo and real never mix).
const CREATE_ORG_SQL = `
WITH me AS (
  SELECT id, is_demo, demo_expires_at FROM app_users
  WHERE id = $1 AND (SELECT count(*) FROM organizations WHERE created_by = $1) < $5
), o AS (
  INSERT INTO organizations (name, industry, description, created_by, is_demo, demo_expires_at)
  SELECT $2, $3, $4, me.id, me.is_demo, me.demo_expires_at FROM me
  RETURNING id, name, industry, is_demo
), m AS (
  INSERT INTO organization_memberships (organization_id, user_id, role) SELECT id, $1, 'OWNER' FROM o
)
SELECT json_build_object('id', id, 'name', name, 'industry', industry, 'role', 'OWNER', 'isDemo', is_demo) AS workspace FROM o`;

organizationRoutes.post('/', async (c) => {
  const input = await parseBody(c, organizationSchema);
  const [row] = await c.var.db.query<{ workspace: WorkspaceSummary }>(CREATE_ORG_SQL, [
    c.get('session')!.user.id,
    input.name,
    input.industry,
    textOrNull(input.description),
    CAPS.workspacesPerUser,
  ]);
  if (!row) limitReached(`You can own at most ${CAPS.workspacesPerUser} workspaces.`);
  return c.json(row.workspace, 201);
});

// ---------------------------------------------------------------------------
// /api/v1/organizations/:orgId/*: one workspace (membership checked first)
// ---------------------------------------------------------------------------
export const workspaceRoutes = new Hono<AppEnv>();
workspaceRoutes.use('*', requireMembership);

const WORKSPACE_JSON = `json_build_object(
  'id', o.id, 'name', o.name, 'industry', o.industry, 'description', o.description, 'role', $2::text,
  'isDemo', o.is_demo, 'demoExpiresAt', o.demo_expires_at, 'createdAt', o.created_at,
  'memberCount', (SELECT count(*)::int FROM organization_memberships m WHERE m.organization_id = o.id))`;

workspaceRoutes.get('/', allow('read'), async (c) => {
  const org = c.get('org');
  const [row] = await c.var.db.query<{ workspace: Workspace }>(
    `SELECT ${WORKSPACE_JSON} AS workspace FROM organizations o WHERE o.id = $1`,
    [org.id, org.role],
  );
  if (!row) notFound('Workspace');
  return c.json(row.workspace);
});

workspaceRoutes.put('/', allow('write'), async (c) => {
  const org = c.get('org');
  const input = await parseBody(c, organizationSchema);
  const [row] = await c.var.db.query<{ workspace: Workspace }>(
    `UPDATE organizations o SET name = $3, industry = $4, description = $5 WHERE o.id = $1
     RETURNING ${WORKSPACE_JSON} AS workspace`,
    [org.id, org.role, input.name, input.industry, textOrNull(input.description)],
  );
  if (!row) notFound('Workspace');
  return c.json(row.workspace);
});

const DASHBOARD_SQL = `
WITH t AS (
  SELECT count(*) FILTER (WHERE status <> 'DONE')::int AS open,
         count(*) FILTER (WHERE status <> 'DONE' AND due_date < ${TODAY})::int AS overdue,
         count(*) FILTER (WHERE completed_at >= now() - interval '7 days')::int AS done7,
         count(*) FILTER (WHERE status = 'TODO')::int AS todo,
         count(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress,
         count(*) FILTER (WHERE status = 'DONE')::int AS done
  FROM tasks WHERE organization_id = $1
), c AS (
  SELECT count(*) FILTER (WHERE status = 'LEAD')::int AS leads,
         count(*) FILTER (WHERE status = 'ACTIVE')::int AS active
  FROM customers WHERE organization_id = $1
), running AS (
  SELECT count(*)::int AS n FROM (
    SELECT r.id FROM workflow_runs r
    LEFT JOIN workflow_run_tasks rt ON rt.workflow_run_id = r.id
    LEFT JOIN tasks tk ON tk.id = rt.task_id
    WHERE r.organization_id = $1
    GROUP BY r.id
    HAVING count(rt.workflow_step_id) = 0 OR count(tk.id) FILTER (WHERE tk.status = 'DONE') < count(rt.workflow_step_id)
  ) x
), activity AS (
  (SELECT 'TASK_COMPLETED' AS type, title::text AS title, completed_at AS at FROM tasks
    WHERE organization_id = $1 AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT 8)
  UNION ALL
  (SELECT 'TASK_CREATED', title::text, created_at FROM tasks WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 8)
  UNION ALL
  (SELECT 'CUSTOMER_ADDED', name::text, created_at FROM customers WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 8)
  UNION ALL
  (SELECT 'RUN_STARTED', w.name::text, r.started_at FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
    WHERE r.organization_id = $1 ORDER BY r.started_at DESC LIMIT 8)
)
SELECT json_build_object(
  'kpis', json_build_object('openTasks', t.open, 'overdueTasks', t.overdue, 'doneLast7Days', t.done7,
                            'leads', c.leads, 'activeCustomers', c.active, 'runningWorkflows', running.n),
  'tasksByStatus', json_build_object('TODO', t.todo, 'IN_PROGRESS', t.in_progress, 'DONE', t.done),
  'recentActivity', coalesce((
    SELECT json_agg(json_build_object('type', a.type, 'title', a.title, 'at', a.at) ORDER BY a.at DESC)
    FROM (SELECT * FROM activity ORDER BY at DESC LIMIT 8) a), '[]'::json)
) AS dashboard
FROM t, c, running`;

workspaceRoutes.get('/dashboard', allow('read'), async (c) => {
  const [row] = await c.var.db.query<{ dashboard: Dashboard }>(DASHBOARD_SQL, [c.get('org').id]);
  return c.json(row!.dashboard);
});

workspaceRoutes.get('/reports', allow('read'), async (c) => {
  const [row] = await c.var.db.query<{ metrics: Report['metrics']; generated_at: Date }>(metricsSql, [c.get('org').id]);
  return c.json<Report>({ metrics: row!.metrics, generatedAt: new Date(row!.generated_at).toISOString() });
});

workspaceRoutes.route('/customers', customerRoutes);
workspaceRoutes.route('/tasks', taskRoutes);
workspaceRoutes.route('/workflows', workflowRoutes);
workspaceRoutes.route('/workflow-runs', runRoutes);
workspaceRoutes.route('/members', memberRoutes);
workspaceRoutes.route('/invitations', invitationRoutes);
workspaceRoutes.route('/ai', aiRoutes);
