// Reusable SQL fragments. They are fixed strings written in code (never built from input);
// all values reach SQL as $n parameters.
import { DbError, PG } from '../db/types';
import { ApiError } from './errors';

/** "Today" for due dates and overdue checks. DoingAll runs on Malaysia time (UTC+8). */
export const TODAY = "(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date";

/** JSON for a person (alias of an app_users row), or null. */
export const personJson = (u: string) =>
  `CASE WHEN ${u}.id IS NULL THEN NULL ELSE json_build_object('id', ${u}.id, 'fullName', ${u}.full_name, 'email', ${u}.email) END`;

export const customerJson = (c: string) => `json_build_object(
  'id', ${c}.id, 'name', ${c}.name, 'email', ${c}.email, 'phone', ${c}.phone, 'status', ${c}.status,
  'notes', ${c}.notes, 'createdAt', ${c}.created_at, 'updatedAt', ${c}.updated_at)`;

/** Task JSON; `a` is a LEFT JOINed app_users alias for the assignee. */
export const taskJson = (t: string, a: string) => `json_build_object(
  'id', ${t}.id, 'title', ${t}.title, 'description', ${t}.description, 'status', ${t}.status,
  'priority', ${t}.priority, 'dueDate', ${t}.due_date,
  'isOverdue', (${t}.status <> 'DONE' AND ${t}.due_date < ${TODAY}),
  'assignee', ${personJson(a)}, 'completedAt', ${t}.completed_at,
  'createdAt', ${t}.created_at, 'updatedAt', ${t}.updated_at)`;

/**
 * The database rejects an assignee who is not a member of the workspace (composite foreign
 * key, db/migrations/0001_init.sql). Turn that into a field error instead of a 500.
 */
export function assigneeError(err: unknown, path: string): never {
  if (
    err instanceof DbError &&
    err.code === PG.FOREIGN_KEY_VIOLATION &&
    (err.constraint === 'tasks_assignee_is_member' || err.constraint === 'workflow_steps_assignee_is_member')
  ) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'Please check the highlighted fields.', [
      { path, message: 'Choose a member of this workspace.' },
    ]);
  }
  throw err;
}

export function notFound(what: string): never {
  throw new ApiError(404, 'NOT_FOUND', `${what} not found.`);
}

export function limitReached(message: string): never {
  throw new ApiError(409, 'LIMIT_REACHED', message);
}

/** Storage caps that keep one account from filling the free 1 GB database. */
export const CAPS = {
  workspacesPerUser: 20,
  customersPerWorkspace: 1000,
  tasksPerWorkspace: 2000,
  workflowsPerWorkspace: 100,
  openInvitationsPerWorkspace: 50,
} as const;
