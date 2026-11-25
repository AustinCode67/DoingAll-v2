import { Hono } from 'hono';
import type { Task, TaskPage } from '../../shared/api';
import { can } from '../../shared/permissions';
import { PRIORITIES, TASK_STATUSES, taskSchema, taskStatusSchema, type TaskInput } from '../../shared/schemas/business';
import { ApiError } from '../lib/errors';
import { booleanParam, enumParam, isUuid, pagination, pathId, searchPattern, textOrNull } from '../lib/query';
import { assigneeError, CAPS, limitReached, notFound, taskJson, TODAY } from '../lib/sql';
import { parseBody } from '../lib/validate';
import { allow } from '../middleware/org';
import type { AppEnv } from '../types';

export const taskRoutes = new Hono<AppEnv>();

const LIST_SQL = `
WITH filtered AS (
  SELECT t.* FROM tasks t
  WHERE t.organization_id = $1
    AND ($2::text IS NULL OR t.status = $2)
    AND ($3::text IS NULL OR t.priority = $3)
    AND (CASE $4::text WHEN 'any' THEN true WHEN 'unassigned' THEN t.assigned_to IS NULL ELSE t.assigned_to = $5::uuid END)
    AND (NOT $6::boolean OR (t.status <> 'DONE' AND t.due_date < ${TODAY}))
    AND ($7::text IS NULL OR t.title ILIKE $7 OR t.description ILIKE $7)
), page AS (
  SELECT * FROM filtered
  ORDER BY CASE WHEN $8::text = 'due' THEN due_date END ASC NULLS LAST, created_at DESC, id DESC
  LIMIT $9 OFFSET $10
)
SELECT
  (SELECT count(*)::int FROM filtered) AS total,
  coalesce((SELECT json_agg(${taskJson('p', 'a')}
                   ORDER BY CASE WHEN $8::text = 'due' THEN p.due_date END ASC NULLS LAST, p.created_at DESC, p.id DESC)
            FROM page p LEFT JOIN app_users a ON a.id = p.assigned_to), '[]'::json) AS items,
  (SELECT json_build_object('TODO', count(*) FILTER (WHERE status = 'TODO'),
                            'IN_PROGRESS', count(*) FILTER (WHERE status = 'IN_PROGRESS'),
                            'DONE', count(*) FILTER (WHERE status = 'DONE'))
   FROM tasks WHERE organization_id = $1) AS status_counts`;

/** assignee = me | unassigned | <member user id>; overdue = true; sort = created (default) | due. */
taskRoutes.get('/', allow('read'), async (c) => {
  const { page, pageSize, limit, offset } = pagination(c);
  const assignee = c.req.query('assignee');
  let mode = 'any';
  let assigneeId: string | null = null;
  if (assignee === 'me') {
    mode = 'user';
    assigneeId = c.get('session')!.user.id;
  } else if (assignee === 'unassigned') {
    mode = 'unassigned';
  } else if (assignee) {
    if (!isUuid(assignee)) throw new ApiError(400, 'VALIDATION_FAILED', 'Please check the request.', [{ path: 'assignee', message: 'Use me, unassigned or a member id.' }]);
    mode = 'user';
    assigneeId = assignee;
  }
  const [row] = await c.var.db.query<{ total: number; items: Task[]; status_counts: TaskPage['statusCounts'] }>(LIST_SQL, [
    c.get('org').id,
    enumParam(c, 'status', TASK_STATUSES),
    enumParam(c, 'priority', PRIORITIES),
    mode,
    assigneeId,
    booleanParam(c, 'overdue'),
    searchPattern(c),
    enumParam(c, 'sort', ['created', 'due'] as const) ?? 'created',
    limit,
    offset,
  ]);
  return c.json<TaskPage>({ items: row!.items, page, pageSize, total: row!.total, statusCounts: row!.status_counts });
});

const ONE_SQL = `SELECT ${taskJson('t', 'a')} AS task FROM tasks t LEFT JOIN app_users a ON a.id = t.assigned_to
  WHERE t.organization_id = $1 AND t.id = $2`;

taskRoutes.get('/:taskId', allow('read'), async (c) => {
  const [row] = await c.var.db.query<{ task: Task }>(ONE_SQL, [c.get('org').id, pathId(c, 'taskId', 'Task')]);
  if (!row) notFound('Task');
  return c.json(row.task);
});

const values = (input: TaskInput) => [
  input.title,
  textOrNull(input.description),
  input.status,
  input.priority,
  input.dueDate ?? null,
  input.assignedTo ?? null,
];

taskRoutes.post('/', allow('write'), async (c) => {
  const input = await parseBody(c, taskSchema);
  const rows = await c.var.db
    .query<{ task: Task }>(
      `WITH ins AS (
         INSERT INTO tasks (organization_id, title, description, status, priority, due_date, assigned_to, created_by)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8 WHERE (SELECT count(*) FROM tasks WHERE organization_id = $1) < $9
         RETURNING *)
       SELECT ${taskJson('ins', 'a')} AS task FROM ins LEFT JOIN app_users a ON a.id = ins.assigned_to`,
      [c.get('org').id, ...values(input), c.get('session')!.user.id, CAPS.tasksPerWorkspace],
    )
    .catch((err) => assigneeError(err, 'assignedTo'));
  if (!rows[0]) limitReached(`A workspace can have at most ${CAPS.tasksPerWorkspace} tasks.`);
  return c.json(rows[0].task, 201);
});

taskRoutes.put('/:taskId', allow('write'), async (c) => {
  const id = pathId(c, 'taskId', 'Task');
  const input = await parseBody(c, taskSchema);
  const rows = await c.var.db
    .query<{ task: Task }>(
      `WITH upd AS (
         UPDATE tasks SET title = $3, description = $4, status = $5, priority = $6, due_date = $7, assigned_to = $8
         WHERE organization_id = $1 AND id = $2 RETURNING *)
       SELECT ${taskJson('upd', 'a')} AS task FROM upd LEFT JOIN app_users a ON a.id = upd.assigned_to`,
      [c.get('org').id, id, ...values(input)],
    )
    .catch((err) => assigneeError(err, 'assignedTo'));
  if (!rows[0]) notFound('Task');
  return c.json(rows[0].task);
});

// Status only. OWNER/ADMIN may move any task; a MEMBER only tasks assigned to them (v1 rule).
taskRoutes.patch('/:taskId/status', allow('read'), async (c) => {
  const id = pathId(c, 'taskId', 'Task');
  const { status } = await parseBody(c, taskStatusSchema);
  const org = c.get('org');
  const [row] = await c.var.db.query<{ found: boolean; task: Task | null }>(
    `WITH target AS (SELECT id, assigned_to FROM tasks WHERE organization_id = $1 AND id = $2),
          upd AS (UPDATE tasks t SET status = $3 FROM target
                  WHERE t.id = target.id AND ($4::boolean OR target.assigned_to = $5::uuid) RETURNING t.*)
     SELECT EXISTS (SELECT 1 FROM target) AS found,
            (SELECT ${taskJson('upd', 'a')} FROM upd LEFT JOIN app_users a ON a.id = upd.assigned_to) AS task`,
    [org.id, id, status, can(org.role, 'write'), c.get('session')!.user.id],
  );
  if (!row!.found) notFound('Task');
  if (!row!.task) throw new ApiError(403, 'FORBIDDEN', 'Members can only change the status of tasks assigned to them.');
  return c.json(row!.task);
});

taskRoutes.delete('/:taskId', allow('write'), async (c) => {
  const rows = await c.var.db.query('DELETE FROM tasks WHERE organization_id = $1 AND id = $2 RETURNING id', [
    c.get('org').id,
    pathId(c, 'taskId', 'Task'),
  ]);
  if (rows.length === 0) notFound('Task');
  return c.body(null, 204);
});
