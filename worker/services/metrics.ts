// The 13 business metrics (keys as in v1 validation/ai.ts). Used by Reports and, in Phase 5,
// as the evidence for AI business recommendations. One statement, $1 = organization id.
import { TODAY } from '../lib/sql';

export const metricsSql = `
WITH t AS (
  SELECT count(*)::int AS "tasksTotal",
         count(*) FILTER (WHERE status = 'DONE')::int AS "tasksDone",
         count(*) FILTER (WHERE status <> 'DONE' AND due_date < ${TODAY})::int AS "tasksOverdue",
         count(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS "tasksInProgress",
         count(*) FILTER (WHERE status <> 'DONE' AND assigned_to IS NULL)::int AS "tasksUnassignedOpen",
         count(*) FILTER (WHERE status <> 'DONE' AND priority = 'URGENT')::int AS "tasksUrgentOpen"
  FROM tasks WHERE organization_id = $1
), c AS (
  SELECT count(*)::int AS "customersTotal",
         count(*) FILTER (WHERE status = 'LEAD')::int AS "customersLeads"
  FROM customers WHERE organization_id = $1
), r AS (
  SELECT r.id,
         count(rt.workflow_step_id) AS total,
         count(tk.id) FILTER (WHERE tk.status = 'DONE') AS done,
         count(rt.workflow_step_id) FILTER (WHERE tk.id IS NULL) AS missing
  FROM workflow_runs r
  LEFT JOIN workflow_run_tasks rt ON rt.workflow_run_id = r.id
  LEFT JOIN tasks tk ON tk.id = rt.task_id
  WHERE r.organization_id = $1
  GROUP BY r.id
), rs AS (
  SELECT count(*)::int AS "workflowRunsTotal",
         count(*) FILTER (WHERE total = 0 OR done < total)::int AS "workflowRunsIncomplete",
         count(*) FILTER (WHERE missing > 0)::int AS "workflowRunsMissingTasks",
         coalesce(sum(total), 0)::int AS "workflowLinkedTasksTotal",
         coalesce(sum(done), 0)::int AS "workflowLinkedTasksDone"
  FROM r
)
SELECT to_jsonb(t) || to_jsonb(c) || to_jsonb(rs) AS metrics, now() AS generated_at
FROM t, c, rs`;
