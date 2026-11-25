-- DoingAll v2: demo start and reset, each callable as ONE statement from the Worker.

-- Workspaces of a user, in the JSON shape the API returns (shared/api.ts WorkspaceSummary).
CREATE FUNCTION user_workspaces_json(p_user_id uuid) RETURNS json
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    json_agg(json_build_object('id', o.id, 'name', o.name, 'industry', o.industry, 'role', m.role, 'isDemo', o.is_demo)
             ORDER BY o.created_at DESC, o.id),
    '[]'::json)
  FROM organization_memberships m
  JOIN organizations o ON o.id = m.organization_id
  WHERE m.user_id = p_user_id
$$;

-- ---------------------------------------------------------------------------
-- start_demo(token_hash, active_cap) -> one row describing the new demo session, or NO row
-- when the cap of active demo workspaces is reached.
-- Creates the demo user (no password), the seeded workspace and the session together.
-- It returns everything the API needs, because a statement that calls this function cannot
-- see the new rows itself (its snapshot is taken before the function runs).
-- ---------------------------------------------------------------------------
CREATE FUNCTION start_demo(p_token_hash text, p_active_cap integer, p_lifetime interval DEFAULT interval '24 hours')
RETURNS TABLE (r_user_id uuid, r_full_name text, r_email text, r_expires_at timestamptz, r_workspaces json)
LANGUAGE plpgsql AS $$
DECLARE
  v_user    uuid;
  v_org     uuid;
  v_expires timestamptz := now() + p_lifetime;
BEGIN
  -- Serialize demo starts so two requests cannot both pass the cap check at the edge.
  PERFORM pg_advisory_xact_lock(72026002);

  IF (SELECT count(*) FROM organizations o WHERE o.is_demo AND o.demo_expires_at > now()) >= p_active_cap THEN
    RETURN;  -- no row: the API answers "demo is busy, try again later"
  END IF;

  INSERT INTO app_users (full_name, email, is_demo, demo_expires_at)
  VALUES ('Demo Visitor', 'demo-' || encode(gen_random_bytes(6), 'hex') || '@example.com', true, v_expires)
  RETURNING id INTO v_user;

  v_org := create_demo_workspace(v_user);

  -- Demo sessions end with the demo: idle and absolute expiry are both the demo expiry.
  INSERT INTO sessions (token_hash, user_id, expires_at, absolute_expires_at)
  VALUES (p_token_hash, v_user, v_expires, v_expires);

  RETURN QUERY
    SELECT u.id, u.full_name::text, u.email::text, v_expires, user_workspaces_json(u.id)
    FROM app_users u WHERE u.id = v_user;
END $$;

-- ---------------------------------------------------------------------------
-- reset_demo(user_id) -> new workspace id
-- Replaces the demo user's workspace with a freshly seeded one. Keeps the user, the
-- session and the original expiry (a reset never extends the 24 hours).
-- ---------------------------------------------------------------------------
CREATE FUNCTION reset_demo(p_user_id uuid) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_teammates uuid[];
BEGIN
  PERFORM 1 FROM app_users u WHERE u.id = p_user_id AND u.is_demo AND u.demo_expires_at > now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active demo user can reset the demo' USING ERRCODE = 'check_violation';
  END IF;

  -- The fictional teammates of the old workspace(s).
  SELECT coalesce(array_agg(DISTINCT m.user_id), '{}') INTO v_teammates
  FROM organization_memberships m
  JOIN organizations o ON o.id = m.organization_id
  WHERE o.created_by = p_user_id AND o.is_demo AND m.user_id <> p_user_id;

  DELETE FROM organizations o WHERE o.created_by = p_user_id AND o.is_demo;
  DELETE FROM app_users u WHERE u.id = ANY (v_teammates) AND u.is_demo;

  RETURN create_demo_workspace(p_user_id);
END $$;
