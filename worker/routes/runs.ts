import { Hono } from 'hono';
import type { Page, RunDetail, RunSummary } from '../../shared/api';
import { isUuid, pagination, pathId } from '../lib/query';
import { ApiError } from '../lib/errors';
import { notFound, personJson, taskJson } from '../lib/sql';
import { allow } from '../middleware/org';
import type { AppEnv } from '../types';

export const runRoutes = new Hono<AppEnv>();

/**
 * Progress comes from the CURRENT status of each linked task: no stored counters to get out
 * of sync. A step whose task was deleted counts as "missing".
 * $1 org  $2 run id or null  $3 workflow id or null
 */
const STATS = `
stats AS (
  SELECT r.id, r.workflow_id, w.name AS workflow_name, r.started_at, r.started_by,
         count(rt.workflow_step_id)::int AS total,
         count(t.id) FILTER (WHERE t.status = 'DONE')::int AS done,
         count(t.id) FILTER (WHERE t.status = 'IN_PROGRESS')::int AS in_progress,
         count(t.id) FILTER (WHERE t.status = 'TODO')::int AS todo,
         count(rt.workflow_step_id) FILTER (WHERE t.id IS NULL)::int AS missing
  FROM workflow_runs r
  JOIN workflows w ON w.id = r.workflow_id AND w.organization_id = r.organization_id
  LEFT JOIN workflow_run_tasks rt ON rt.workflow_run_id = r.id
  LEFT JOIN tasks t ON t.id = rt.task_id
  WHERE r.organization_id = $1 AND ($2::uuid IS NULL OR r.id = $2) AND ($3::uuid IS NULL OR r.workflow_id = $3)
  GROUP BY r.id, w.name
)`;

const runJson = (s: string, u: string) => `json_build_object(
  'id', ${s}.id, 'workflowId', ${s}.workflow_id, 'workflowName', ${s}.workflow_name, 'startedAt', ${s}.started_at,
  'startedBy', ${personJson(u)},
  'totalTasks', ${s}.total, 'doneTasks', ${s}.done, 'inProgressTasks', ${s}.in_progress,
  'todoTasks', ${s}.todo, 'missingTasks', ${s}.missing,
  'progressPercent', CASE WHEN ${s}.total = 0 THEN 0 ELSE round(${s}.done * 100.0 / ${s}.total)::int END,
  'status', CASE WHEN ${s}.missing > 0 THEN 'NEEDS_ATTENTION'
                 WHEN ${s}.total > 0 AND ${s}.done = ${s}.total THEN 'COMPLETED'
                 WHEN ${s}.done > 0 OR ${s}.in_progress > 0 THEN 'IN_PROGRESS'
                 ELSE 'NOT_STARTED' END)`;

runRoutes.get('/', allow('read'), async (c) => {
  const { page, pageSize, limit, offset } = pagination(c);
  const workflowId = c.req.query('workflowId');
  if (workflowId && !isUuid(workflowId)) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'Please check the request.', [{ path: 'workflowId', message: 'Invalid id.' }]);
  }
  const [row] = await c.var.db.query<{ total: number; items: RunSummary[] }>(
    `WITH ${STATS}
     SELECT (SELECT count(*)::int FROM stats) AS total,
            coalesce((SELECT json_agg(${runJson('s', 'u')} ORDER BY s.started_at DESC, s.id DESC)
                      FROM (SELECT * FROM stats ORDER BY started_at DESC, id DESC LIMIT $4 OFFSET $5) s
                      LEFT JOIN app_users u ON u.id = s.started_by), '[]'::json) AS items`,
    [c.get('org').id, null, workflowId ?? null, limit, offset],
  );
  return c.json<Page<RunSummary>>({ items: row!.items, page, pageSize, total: row!.total });
});

runRoutes.get('/:runId', allow('read'), async (c) => {
  const runId = pathId(c, 'runId', 'Workflow run');
  const [row] = await c.var.db.query<{ run: RunSummary | null; tasks: RunDetail['tasks'] }>(
    `WITH ${STATS}
     SELECT (SELECT ${runJson('s', 'u')} FROM stats s LEFT JOIN app_users u ON u.id = s.started_by) AS run,
            coalesce((SELECT json_agg(json_build_object(
                        'stepOrder', st.step_order, 'stepTitle', st.title,
                        'task', CASE WHEN t.id IS NULL THEN NULL ELSE ${taskJson('t', 'a')} END) ORDER BY st.step_order)
                      FROM workflow_run_tasks rt
                      JOIN workflow_runs r ON r.id = rt.workflow_run_id AND r.organization_id = $1
                      JOIN workflow_steps st ON st.id = rt.workflow_step_id
                      LEFT JOIN tasks t ON t.id = rt.task_id
                      LEFT JOIN app_users a ON a.id = t.assigned_to
                      WHERE rt.workflow_run_id = $2), '[]'::json) AS tasks`,
    [c.get('org').id, runId, null],
  );
  if (!row?.run) notFound('Workflow run');
  return c.json<RunDetail>({ run: row.run, tasks: row.tasks });
});
