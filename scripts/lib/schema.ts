// Every application table. A test keeps this list equal to what the migrations create.
export const TABLES = [
  'app_users',
  'organizations',
  'organization_memberships',
  'customers',
  'tasks',
  'workflows',
  'workflow_steps',
  'workflow_runs',
  'workflow_run_tasks',
  'member_invitations',
  'sessions',
  'ai_usage',
  'idempotency_keys',
  'schema_migrations',
] as const;

/** Functions the Worker relies on. */
export const FUNCTIONS = [
  'create_demo_workspace(uuid)',
  'cleanup_expired(timestamp with time zone)',
  'user_workspaces_json(uuid)',
  'start_demo(text,integer,interval)',
  'reset_demo(uuid)',
] as const;

// Neon project doingall-v2 runs Postgres 18.7 (decision 2026-11-25); PGlite 0.5.17 runs 18.7 too.
export const EXPECTED_POSTGRES_MAJOR = 18;
