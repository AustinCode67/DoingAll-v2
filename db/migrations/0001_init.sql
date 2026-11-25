-- DoingAll v2: core schema.
-- Ported from v1 Flyway V1-V6 (the logic, not the files), plus the v2 tables.
-- Applied only by `npm.cmd run db:migrate`, which wraps this file in one transaction.
-- Forward-only: never edit this file after it has been applied anywhere.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Keeps updated_at current on every UPDATE.
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
CREATE TABLE app_users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name       varchar(120) NOT NULL,
  email           varchar(254) NOT NULL,
  password_hash   text,                       -- bcrypt from pgcrypto crypt(); NULL for demo users
  is_demo         boolean NOT NULL DEFAULT false,
  demo_expires_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_users_full_name_not_blank CHECK (length(btrim(full_name)) > 0),
  -- The API trims and lower-cases emails; the database refuses anything else.
  CONSTRAINT app_users_email_normalized CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  -- pgcrypto gen_salt('bf', n) produces the $2a$ variant; cost 10-14 is accepted.
  CONSTRAINT app_users_password_hash_bcrypt CHECK (password_hash IS NULL OR password_hash ~ '^\$2a\$1[0-4]\$[./A-Za-z0-9]{53}$'),
  -- Real users always have a password and never expire; demo users never have a password and always expire.
  CONSTRAINT app_users_demo_shape CHECK (
    (is_demo AND password_hash IS NULL AND demo_expires_at IS NOT NULL)
    OR (NOT is_demo AND password_hash IS NOT NULL AND demo_expires_at IS NULL)
  )
);
CREATE UNIQUE INDEX app_users_email_key ON app_users (lower(email));
CREATE INDEX app_users_demo_expires_idx ON app_users (demo_expires_at) WHERE is_demo;
CREATE TRIGGER app_users_set_updated_at BEFORE UPDATE ON app_users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Organizations (workspaces) and memberships
-- ---------------------------------------------------------------------------
CREATE TABLE organizations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            varchar(150) NOT NULL,
  industry        varchar(80) NOT NULL DEFAULT 'OTHER',
  description     varchar(500),
  created_by      uuid NOT NULL REFERENCES app_users (id),   -- no cascade: delete orgs before their creator
  is_demo         boolean NOT NULL DEFAULT false,
  demo_expires_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organizations_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT organizations_industry_not_blank CHECK (length(btrim(industry)) > 0),
  CONSTRAINT organizations_demo_shape CHECK (
    (is_demo AND demo_expires_at IS NOT NULL) OR (NOT is_demo AND demo_expires_at IS NULL)
  )
);
CREATE INDEX organizations_created_by_idx ON organizations (created_by);
CREATE INDEX organizations_demo_expires_idx ON organizations (demo_expires_at) WHERE is_demo;
CREATE TRIGGER organizations_set_updated_at BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE organization_memberships (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES app_users (id) ON DELETE CASCADE,
  role            varchar(20) NOT NULL,
  joined_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id),
  CONSTRAINT organization_memberships_role CHECK (role IN ('OWNER', 'ADMIN', 'MEMBER'))
);
CREATE INDEX organization_memberships_user_idx ON organization_memberships (user_id);
-- Exactly one OWNER per workspace (v1 never allowed the owner to change).
CREATE UNIQUE INDEX organization_memberships_one_owner ON organization_memberships (organization_id) WHERE role = 'OWNER';

-- Demo isolation: demo users may only belong to (and create) demo workspaces, and real
-- users only real ones. This is what lets the cron job delete demo data safely.
CREATE FUNCTION enforce_demo_isolation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  user_is_demo boolean;
  org_is_demo  boolean;
BEGIN
  IF TG_TABLE_NAME = 'organizations' THEN
    SELECT u.is_demo INTO user_is_demo FROM app_users u WHERE u.id = NEW.created_by;
    org_is_demo := NEW.is_demo;
  ELSE
    SELECT u.is_demo INTO user_is_demo FROM app_users u WHERE u.id = NEW.user_id;
    SELECT o.is_demo INTO org_is_demo FROM organizations o WHERE o.id = NEW.organization_id;
  END IF;
  -- Missing rows are left to the foreign keys to report.
  IF user_is_demo IS NOT NULL AND org_is_demo IS NOT NULL AND user_is_demo <> org_is_demo THEN
    RAISE EXCEPTION 'Demo users and demo workspaces must stay isolated'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'demo_isolation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER organizations_demo_isolation BEFORE INSERT OR UPDATE OF created_by, is_demo ON organizations
  FOR EACH ROW EXECUTE FUNCTION enforce_demo_isolation();
CREATE TRIGGER organization_memberships_demo_isolation BEFORE INSERT OR UPDATE OF organization_id, user_id ON organization_memberships
  FOR EACH ROW EXECUTE FUNCTION enforce_demo_isolation();

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name            varchar(160) NOT NULL,
  email           varchar(254),
  phone           varchar(40),
  status          varchar(20) NOT NULL DEFAULT 'LEAD',
  notes           varchar(1000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT customers_email_normalized CHECK (email IS NULL OR email = lower(btrim(email))),
  CONSTRAINT customers_status CHECK (status IN ('LEAD', 'ACTIVE', 'INACTIVE'))
);
CREATE INDEX customers_org_created_idx ON customers (organization_id, created_at DESC, id DESC);
CREATE INDEX customers_org_status_idx ON customers (organization_id, status);
CREATE INDEX customers_org_name_idx ON customers (organization_id, lower(name));
CREATE TRIGGER customers_set_updated_at BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
CREATE TABLE tasks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  title           varchar(180) NOT NULL,
  description     varchar(2000),
  status          varchar(20) NOT NULL DEFAULT 'TODO',
  priority        varchar(10) NOT NULL DEFAULT 'MEDIUM',
  due_date        date,
  assigned_to     uuid,
  created_by      uuid NOT NULL REFERENCES app_users (id),   -- no cascade: delete orgs before their users
  completed_at    timestamptz,                               -- maintained by tasks_track_completion
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tasks_title_not_blank CHECK (length(btrim(title)) > 0),
  CONSTRAINT tasks_status CHECK (status IN ('TODO', 'IN_PROGRESS', 'DONE')),
  CONSTRAINT tasks_priority CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  CONSTRAINT tasks_completed_at_matches_status CHECK ((status = 'DONE') = (completed_at IS NOT NULL)),
  -- The assignee must be a member of the same workspace. Removing the member unassigns the task.
  CONSTRAINT tasks_assignee_is_member FOREIGN KEY (organization_id, assigned_to)
    REFERENCES organization_memberships (organization_id, user_id) ON DELETE SET NULL (assigned_to)
);
CREATE INDEX tasks_org_created_idx ON tasks (organization_id, created_at DESC, id DESC);
CREATE INDEX tasks_org_status_idx ON tasks (organization_id, status);
CREATE INDEX tasks_org_assignee_idx ON tasks (organization_id, assigned_to);
CREATE INDEX tasks_org_due_idx ON tasks (organization_id, due_date);
CREATE INDEX tasks_org_completed_idx ON tasks (organization_id, completed_at);
CREATE INDEX tasks_created_by_idx ON tasks (created_by);
CREATE TRIGGER tasks_set_updated_at BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- completed_at is set when a task becomes DONE and cleared when it leaves DONE.
-- An INSERT may supply a historical completed_at (used by the demo seed).
CREATE FUNCTION tasks_track_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'DONE' THEN
    NEW.completed_at := NULL;
  ELSIF TG_OP = 'UPDATE' AND OLD.status <> 'DONE' THEN
    NEW.completed_at := now();
  ELSIF NEW.completed_at IS NULL THEN
    NEW.completed_at := now();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tasks_track_completion BEFORE INSERT OR UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION tasks_track_completion();

-- ---------------------------------------------------------------------------
-- Workflows, steps, runs
-- ---------------------------------------------------------------------------
CREATE TABLE workflows (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name            varchar(150) NOT NULL,
  description     varchar(1000),
  status          varchar(12) NOT NULL DEFAULT 'DRAFT',
  created_by      uuid NOT NULL REFERENCES app_users (id),   -- no cascade
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workflows_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT workflows_status CHECK (status IN ('DRAFT', 'ACTIVE')),
  -- Target for (workflow, workspace) foreign keys, so steps/runs can never cross workspaces.
  CONSTRAINT workflows_id_org_key UNIQUE (id, organization_id)
);
CREATE INDEX workflows_org_created_idx ON workflows (organization_id, created_at DESC, id DESC);
CREATE INDEX workflows_created_by_idx ON workflows (created_by);
CREATE TRIGGER workflows_set_updated_at BEFORE UPDATE ON workflows
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE workflow_steps (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id     uuid NOT NULL,
  organization_id uuid NOT NULL,
  step_order      integer NOT NULL,
  title           varchar(180) NOT NULL,
  description     varchar(2000),
  priority        varchar(10) NOT NULL DEFAULT 'MEDIUM',
  due_in_days     integer,
  assigned_to     uuid,
  CONSTRAINT workflow_steps_title_not_blank CHECK (length(btrim(title)) > 0),
  CONSTRAINT workflow_steps_order_range CHECK (step_order BETWEEN 1 AND 20),
  CONSTRAINT workflow_steps_priority CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  CONSTRAINT workflow_steps_due_range CHECK (due_in_days BETWEEN 0 AND 365),
  CONSTRAINT workflow_steps_unique_order UNIQUE (workflow_id, step_order),
  CONSTRAINT workflow_steps_workflow_fk FOREIGN KEY (workflow_id, organization_id)
    REFERENCES workflows (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT workflow_steps_assignee_is_member FOREIGN KEY (organization_id, assigned_to)
    REFERENCES organization_memberships (organization_id, user_id) ON DELETE SET NULL (assigned_to)
);
CREATE INDEX workflow_steps_org_assignee_idx ON workflow_steps (organization_id, assigned_to);

CREATE TABLE workflow_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  workflow_id     uuid NOT NULL,
  started_by      uuid NOT NULL REFERENCES app_users (id),   -- no cascade
  started_at      timestamptz NOT NULL DEFAULT now(),
  -- No cascade: an ACTIVE workflow with runs cannot be deleted (only drafts can).
  CONSTRAINT workflow_runs_workflow_fk FOREIGN KEY (workflow_id, organization_id)
    REFERENCES workflows (id, organization_id)
);
CREATE INDEX workflow_runs_org_started_idx ON workflow_runs (organization_id, started_at DESC, id DESC);
CREATE INDEX workflow_runs_workflow_idx ON workflow_runs (workflow_id, organization_id);
CREATE INDEX workflow_runs_started_by_idx ON workflow_runs (started_by);

CREATE TABLE workflow_run_tasks (
  workflow_run_id  uuid NOT NULL REFERENCES workflow_runs (id) ON DELETE CASCADE,
  workflow_step_id uuid NOT NULL REFERENCES workflow_steps (id),
  task_id          uuid REFERENCES tasks (id) ON DELETE SET NULL,  -- a deleted task shows as "missing"
  PRIMARY KEY (workflow_run_id, workflow_step_id)
);
CREATE INDEX workflow_run_tasks_step_idx ON workflow_run_tasks (workflow_step_id);
CREATE UNIQUE INDEX workflow_run_tasks_task_key ON workflow_run_tasks (task_id) WHERE task_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Invitations (copyable link; only the SHA-256 of the token is stored)
-- ---------------------------------------------------------------------------
CREATE TABLE member_invitations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  email           varchar(254) NOT NULL,
  role            varchar(12) NOT NULL,
  token_hash      char(64) NOT NULL,
  invited_by      uuid NOT NULL REFERENCES app_users (id),   -- no cascade
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  accepted_at     timestamptz,
  revoked_at      timestamptz,
  CONSTRAINT member_invitations_email_normalized CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  CONSTRAINT member_invitations_role CHECK (role IN ('ADMIN', 'MEMBER')),
  CONSTRAINT member_invitations_token_hash_hex CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT member_invitations_token_hash_key UNIQUE (token_hash),
  CONSTRAINT member_invitations_state CHECK (accepted_at IS NULL OR revoked_at IS NULL),
  CONSTRAINT member_invitations_expiry_after_creation CHECK (expires_at > created_at)
);
CREATE INDEX member_invitations_org_created_idx ON member_invitations (organization_id, created_at DESC);
CREATE INDEX member_invitations_invited_by_idx ON member_invitations (invited_by);
-- At most one open (not accepted, not revoked) invitation per email per workspace.
-- The invite route revokes an expired open invitation before creating a new one.
CREATE UNIQUE INDEX member_invitations_one_open_per_email ON member_invitations (organization_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- Sessions (only the SHA-256 of the cookie token is stored)
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
  token_hash          char(64) PRIMARY KEY,
  user_id             uuid NOT NULL REFERENCES app_users (id) ON DELETE CASCADE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,   -- idle expiry (sliding)
  absolute_expires_at timestamptz NOT NULL,   -- hard limit, never extended
  CONSTRAINT sessions_token_hash_hex CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT sessions_expiry_order CHECK (expires_at <= absolute_expires_at)
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);
CREATE INDEX sessions_absolute_expires_idx ON sessions (absolute_expires_at);

-- ---------------------------------------------------------------------------
-- AI usage counters for daily caps (UTC days, matching the Workers AI reset)
-- ---------------------------------------------------------------------------
CREATE TABLE ai_usage (
  day       date NOT NULL,
  user_id   uuid NOT NULL,   -- no FK on purpose: deleting a demo user must not lower today's global count
  operation text NOT NULL,
  count     integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id, operation),
  CONSTRAINT ai_usage_operation CHECK (operation IN ('suggest', 'refine', 'analyze', 'recommendations')),
  CONSTRAINT ai_usage_count_non_negative CHECK (count >= 0)
);

-- ---------------------------------------------------------------------------
-- Idempotency keys (workflow launch). Only the SHA-256 of the client key is stored.
-- ---------------------------------------------------------------------------
CREATE TABLE idempotency_keys (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES app_users (id) ON DELETE CASCADE,
  operation       varchar(200) NOT NULL,
  key_hash        char(64) NOT NULL,
  response        jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id, operation, key_hash),
  CONSTRAINT idempotency_keys_key_hash_hex CHECK (key_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idempotency_keys_user_idx ON idempotency_keys (user_id);
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys (created_at);
