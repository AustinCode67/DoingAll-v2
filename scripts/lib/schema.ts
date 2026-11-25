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
export const FUNCTIONS = ['create_demo_workspace(uuid)', 'cleanup_expired(timestamp with time zone)'] as const;

export const EXPECTED_POSTGRES_MAJOR = 17;
