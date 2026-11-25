import { Hono } from 'hono';
import type { LaunchResult, Page, Workflow, WorkflowSummary } from '../../shared/api';
import { workflowSchema, type WorkflowInput } from '../../shared/schemas/business';
import { DbError, PG } from '../db/types';
import { sha256Hex } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import { pagination, pathId, textOrNull } from '../lib/query';
import { assigneeError, CAPS, limitReached, notFound, personJson, TODAY } from '../lib/sql';
import { parseBody } from '../lib/validate';
import { allow } from '../middleware/org';
import type { AppEnv } from '../types';

export const workflowRoutes = new Hono<AppEnv>();

/** Full workflow JSON with ordered steps. $1 = organization id, $2 = workflow id. */
const DETAIL_SQL = `
SELECT w.status, json_build_object(
  'id', w.id, 'name', w.name, 'description', w.description, 'status', w.status,
  'runCount', (SELECT count(*)::int FROM workflow_runs r WHERE r.workflow_id = w.id),
  'createdAt', w.created_at, 'updatedAt', w.updated_at,
  'steps', coalesce((
    SELECT json_agg(json_build_object(
      'id', s.id, 'stepOrder', s.step_order, 'title', s.title, 'description', s.description,
      'priority', s.priority, 'dueInDays', s.due_in_days, 'assignee', ${personJson('a')}) ORDER BY s.step_order)
    FROM workflow_steps s LEFT JOIN app_users a ON a.id = s.assigned_to
    WHERE s.workflow_id = w.id), '[]'::json)
) AS workflow
FROM workflows w WHERE w.organization_id = $1 AND w.id = $2`;

/** Steps as JSON for jsonb_to_recordset (order = position in the array). */
const stepsJson = (input: WorkflowInput) =>
  JSON.stringify(
    input.steps.map((s, i) => ({
      ord: i + 1,
      title: s.title,
      description: textOrNull(s.description),
      priority: s.priority,
      due_in_days: s.dueInDays ?? null,
      assigned_to: s.assignedTo ?? null,
    })),
  );

/** Steps JSON parameter (e.g. "$6") unpacked into rows. */
const stepsRecordset = (param: string) =>
  `jsonb_to_recordset(${param}::jsonb) AS x(ord int, title text, description text, priority text, due_in_days int, assigned_to uuid)`;

workflowRoutes.get('/', allow('read'), async (c) => {
  const { page, pageSize, limit, offset } = pagination(c);
  const [row] = await c.var.db.query<{ total: number; items: WorkflowSummary[] }>(
    `SELECT
       (SELECT count(*)::int FROM workflows WHERE organization_id = $1) AS total,
       coalesce((SELECT json_agg(json_build_object(
           'id', w.id, 'name', w.name, 'description', w.description, 'status', w.status,
           'stepCount', (SELECT count(*)::int FROM workflow_steps s WHERE s.workflow_id = w.id),
           'runCount', (SELECT count(*)::int FROM workflow_runs r WHERE r.workflow_id = w.id),
           'createdAt', w.created_at, 'updatedAt', w.updated_at) ORDER BY w.created_at DESC, w.id DESC)
         FROM (SELECT * FROM workflows WHERE organization_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3) w),
         '[]'::json) AS items`,
    [c.get('org').id, limit, offset],
  );
  return c.json<Page<WorkflowSummary>>({ items: row!.items, page, pageSize, total: row!.total });
});

workflowRoutes.get('/:workflowId', allow('read'), async (c) => {
  const [row] = await c.var.db.query<{ workflow: Workflow }>(DETAIL_SQL, [c.get('org').id, pathId(c, 'workflowId', 'Workflow')]);
  if (!row) notFound('Workflow');
  return c.json(row.workflow);
});

// Create: workflow + all steps in one statement, then read it back, in ONE transaction.
workflowRoutes.post('/', allow('write'), async (c) => {
  const input = await parseBody(c, workflowSchema);
  const org = c.get('org');
  const id = crypto.randomUUID();
  const results = await c.var.db
    .transaction([
      {
        text: `WITH w AS (
                 INSERT INTO workflows (id, organization_id, name, description, created_by)
                 SELECT $2, $1, $3, $4, $5 WHERE (SELECT count(*) FROM workflows WHERE organization_id = $1) < $7
                 RETURNING id)
               INSERT INTO workflow_steps (workflow_id, organization_id, step_order, title, description, priority, due_in_days, assigned_to)
               SELECT w.id, $1, x.ord, x.title, x.description, x.priority, x.due_in_days, x.assigned_to
               FROM w, ${stepsRecordset('$6')}`,
        params: [org.id, id, input.name, textOrNull(input.description), c.get('session')!.user.id, stepsJson(input), CAPS.workflowsPerWorkspace],
      },
      { text: DETAIL_SQL, params: [org.id, id] },
    ])
    .catch((err) => assigneeError(err, 'steps'));
  const row = results[1]?.[0] as { workflow: Workflow } | undefined;
  if (!row) limitReached(`A workspace can have at most ${CAPS.workflowsPerWorkspace} workflows.`);
  return c.json(row.workflow, 201);
});

// Edit (DRAFT only): rename + replace all steps + read back, in ONE transaction.
// If the workflow is not a draft, the first two statements change nothing.
workflowRoutes.put('/:workflowId', allow('write'), async (c) => {
  const id = pathId(c, 'workflowId', 'Workflow');
  const input = await parseBody(c, workflowSchema);
  const org = c.get('org');
  const results = await c.var.db
    .transaction([
      {
        text: `WITH w AS (UPDATE workflows SET name = $3, description = $4
                          WHERE organization_id = $1 AND id = $2 AND status = 'DRAFT' RETURNING id)
               DELETE FROM workflow_steps WHERE workflow_id IN (SELECT id FROM w)`,
        params: [org.id, id, input.name, textOrNull(input.description)],
      },
      {
        text: `INSERT INTO workflow_steps (workflow_id, organization_id, step_order, title, description, priority, due_in_days, assigned_to)
               SELECT $2, $1, x.ord, x.title, x.description, x.priority, x.due_in_days, x.assigned_to
               FROM ${stepsRecordset('$3')}
               WHERE EXISTS (SELECT 1 FROM workflows WHERE organization_id = $1 AND id = $2 AND status = 'DRAFT')`,
        params: [org.id, id, stepsJson(input)],
      },
      { text: DETAIL_SQL, params: [org.id, id] },
    ])
    .catch((err) => assigneeError(err, 'steps'));
  const row = results[2]?.[0] as { status: string; workflow: Workflow } | undefined;
  if (!row) notFound('Workflow');
  if (row.status !== 'DRAFT') throw new ApiError(409, 'CONFLICT', 'Only draft workflows can be edited.');
  return c.json(row.workflow);
});

// Activate (DRAFT -> ACTIVE). Activating an already active workflow is a no-op.
workflowRoutes.post('/:workflowId/activate', allow('write'), async (c) => {
  const id = pathId(c, 'workflowId', 'Workflow');
  const org = c.get('org');
  const results = await c.var.db.transaction([
    { text: "UPDATE workflows SET status = 'ACTIVE' WHERE organization_id = $1 AND id = $2 AND status = 'DRAFT'", params: [org.id, id] },
    { text: DETAIL_SQL, params: [org.id, id] },
  ]);
  const row = results[1]?.[0] as { workflow: Workflow } | undefined;
  if (!row) notFound('Workflow');
  return c.json(row.workflow);
});

workflowRoutes.delete('/:workflowId', allow('write'), async (c) => {
  const [row] = await c.var.db.query<{ status: string | null; deleted: boolean }>(
    `WITH target AS (SELECT id, status FROM workflows WHERE organization_id = $1 AND id = $2),
          del AS (DELETE FROM workflows w USING target WHERE w.id = target.id AND target.status = 'DRAFT' RETURNING w.id)
     SELECT (SELECT status FROM target) AS status, EXISTS (SELECT 1 FROM del) AS deleted`,
    [c.get('org').id, pathId(c, 'workflowId', 'Workflow')],
  );
  if (!row!.status) notFound('Workflow');
  if (!row!.deleted) throw new ApiError(409, 'CONFLICT', 'Only draft workflows can be deleted. Active workflows keep their run history.');
  return c.body(null, 204);
});

/**
 * Launch: ONE statement creates the run, one TODO task per step and the run-to-task links,
 * and stores the response under the Idempotency-Key, all or nothing.
 *  - Same key again: the stored response is returned and nothing new is created.
 *  - Two identical requests at once: both try to insert the same idempotency_keys primary
 *    key; Postgres rejects the second, which rolls back that whole statement (including its
 *    tasks), and the API then returns the first request's stored response.
 * $1 org  $2 user  $3 operation  $4 key hash  $5 workflow id  $6 task cap
 */
const LAUNCH_SQL = `
WITH prior AS (
  SELECT response FROM idempotency_keys
  WHERE organization_id = $1 AND user_id = $2 AND operation = $3 AND key_hash = $4
), wf AS (
  SELECT w.id FROM workflows w
  WHERE w.organization_id = $1 AND w.id = $5 AND w.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM prior)
    AND (SELECT count(*) FROM tasks WHERE organization_id = $1)
        + (SELECT count(*) FROM workflow_steps WHERE workflow_id = $5) <= $6
), run AS (
  INSERT INTO workflow_runs (organization_id, workflow_id, started_by)
  SELECT $1, wf.id, $2 FROM wf
  RETURNING id, started_at
), planned AS MATERIALIZED (
  -- Task ids are generated once here so each task can be linked to its step.
  SELECT s.id AS step_id, gen_random_uuid() AS task_id, s.title, s.description, s.priority, s.due_in_days, s.assigned_to
  FROM workflow_steps s JOIN wf ON s.workflow_id = wf.id
), new_tasks AS (
  INSERT INTO tasks (id, organization_id, title, description, status, priority, due_date, assigned_to, created_by)
  SELECT p.task_id, $1, p.title, p.description, 'TODO', p.priority,
         CASE WHEN p.due_in_days IS NULL THEN NULL ELSE ${TODAY} + p.due_in_days END,
         p.assigned_to, $2
  FROM planned p CROSS JOIN run
  RETURNING id
), links AS (
  INSERT INTO workflow_run_tasks (workflow_run_id, workflow_step_id, task_id)
  SELECT run.id, p.step_id, p.task_id FROM run CROSS JOIN planned p
  RETURNING task_id
), result AS (
  SELECT json_build_object('runId', run.id, 'workflowId', $5::uuid,
                           'tasksCreated', (SELECT count(*)::int FROM new_tasks), 'startedAt', run.started_at) AS body
  FROM run
), saved AS (
  INSERT INTO idempotency_keys (organization_id, user_id, operation, key_hash, response)
  SELECT $1, $2, $3, $4, body::jsonb FROM result
)
SELECT (SELECT response FROM prior) AS replay,
       (SELECT body FROM result) AS created,
       (SELECT status FROM workflows WHERE organization_id = $1 AND id = $5) AS workflow_status,
       (SELECT count(*)::int FROM links) AS linked`;

const KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

workflowRoutes.post('/:workflowId/launch', allow('write'), async (c) => {
  const workflowId = pathId(c, 'workflowId', 'Workflow');
  const key = c.req.header('Idempotency-Key');
  if (!key || !KEY_PATTERN.test(key)) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'Send an Idempotency-Key header (16-128 letters, digits, - or _).', [
      { path: 'Idempotency-Key', message: 'Required: a unique value per launch attempt.' },
    ]);
  }
  const org = c.get('org');
  const params = [org.id, c.get('session')!.user.id, `launch:${workflowId}`, await sha256Hex(key), workflowId, CAPS.tasksPerWorkspace];

  let row: { replay: LaunchResult | null; created: LaunchResult | null; workflow_status: string | null } | undefined;
  try {
    [row] = await c.var.db.query(LAUNCH_SQL, params);
  } catch (err) {
    if (!(err instanceof DbError && err.code === PG.UNIQUE_VIOLATION && err.constraint === 'idempotency_keys_pkey')) throw err;
    // A concurrent request with the same key won the race; its launch is the result.
    const [prior] = await c.var.db.query<{ response: LaunchResult }>(
      'SELECT response FROM idempotency_keys WHERE organization_id = $1 AND user_id = $2 AND operation = $3 AND key_hash = $4',
      params.slice(0, 4),
    );
    if (!prior) throw err;
    row = { replay: prior.response, created: null, workflow_status: 'ACTIVE' };
  }

  if (row!.replay) {
    c.header('Idempotent-Replayed', 'true');
    return c.json(row!.replay, 201);
  }
  if (row!.created) return c.json(row!.created, 201);
  if (!row!.workflow_status) notFound('Workflow');
  if (row!.workflow_status !== 'ACTIVE') throw new ApiError(409, 'CONFLICT', 'Activate the workflow before launching it.');
  return limitReached(`A workspace can have at most ${CAPS.tasksPerWorkspace} tasks.`);
});
