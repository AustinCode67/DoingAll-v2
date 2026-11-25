-- DoingAll v2: demo mode.
-- create_demo_workspace() seeds a fictional workspace entirely inside Postgres, so the
-- Worker spends almost no CPU on it. cleanup_expired() is the 6-hourly cron job.
-- All companies, people, emails and phone numbers below are fictional.

-- ---------------------------------------------------------------------------
-- create_demo_workspace(user_id) -> organization id
-- The caller has already inserted the demo user (is_demo = true, demo_expires_at set).
-- Creates 3 fictional teammates, 1 workspace, 12 customers, 15 standalone tasks,
-- 3 workflows (onboarding ACTIVE with 2 completed runs = 10 more tasks, supplier
-- review ACTIVE, handover checklist DRAFT). Total: 25 tasks.
-- ---------------------------------------------------------------------------
CREATE FUNCTION create_demo_workspace(p_user_id uuid) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_owner     app_users%ROWTYPE;
  v_org       uuid := gen_random_uuid();
  v_admin     uuid := gen_random_uuid();
  v_member1   uuid := gen_random_uuid();
  v_member2   uuid := gen_random_uuid();
  v_wf_onboard  uuid := gen_random_uuid();
  v_wf_supplier uuid := gen_random_uuid();
  v_wf_handover uuid := gen_random_uuid();
  v_tag       text := encode(gen_random_bytes(4), 'hex');   -- keeps teammate emails globally unique
  v_today     date := (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date;
  v_run       uuid;
  v_started   timestamptz;
  v_days_ago  integer;
BEGIN
  SELECT * INTO v_owner FROM app_users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demo user not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT v_owner.is_demo THEN
    RAISE EXCEPTION 'create_demo_workspace only accepts demo users' USING ERRCODE = 'check_violation';
  END IF;

  -- Fictional teammates share the owner's expiry so cleanup removes them together.
  INSERT INTO app_users (id, full_name, email, is_demo, demo_expires_at) VALUES
    (v_admin,   'Aisha Rahman', 'aisha.rahman+' || v_tag || '@example.com', true, v_owner.demo_expires_at),
    (v_member1, 'Daniel Tan',   'daniel.tan+'   || v_tag || '@example.com', true, v_owner.demo_expires_at),
    (v_member2, 'Priya Nair',   'priya.nair+'   || v_tag || '@example.com', true, v_owner.demo_expires_at);

  INSERT INTO organizations (id, name, industry, description, created_by, is_demo, demo_expires_at)
  VALUES (v_org, 'Brightfern Studio', 'PROFESSIONAL_SERVICES',
          'A fictional interior design studio in Kuala Lumpur, created for this demo. All people and companies are made up.',
          p_user_id, true, v_owner.demo_expires_at);

  INSERT INTO organization_memberships (organization_id, user_id, role) VALUES
    (v_org, p_user_id, 'OWNER'),
    (v_org, v_admin,   'ADMIN'),
    (v_org, v_member1, 'MEMBER'),
    (v_org, v_member2, 'MEMBER');

  -- 12 customers: 6 ACTIVE, 4 LEAD, 2 INACTIVE.
  INSERT INTO customers (organization_id, name, email, phone, status, notes, created_at, updated_at)
  SELECT v_org, c.name, c.email, c.phone, c.status, c.notes,
         now() - make_interval(days => c.age), now() - make_interval(days => c.age)
  FROM (VALUES
    ('Mei Ling Wong',          'meiling.wong@example.com',   '+60 00-0000 0101', 'ACTIVE',   'Condo renovation in Mont Kiara. Prefers updates by message.', 60),
    ('Arjun Pillai',           'arjun.pillai@example.com',   '+60 00-0000 0102', 'LEAD',     'Asked for a quote for a home office makeover.', 4),
    ('Nur Aina Hassan',        'nuraina.hassan@example.com', NULL,               'LEAD',     'Met at the home design fair. Interested in kitchen layouts.', 9),
    ('Lakeside Dental Care',   'frontdesk@example.org',      '+60 00-0000 0104', 'ACTIVE',   'Waiting room refresh, phase 2 planned for next quarter.', 45),
    ('Hartono Family',         'hartono.family@example.com', NULL,               'INACTIVE', 'Project finished last year. Possible repeat client.', 200),
    ('Pine & Pebble Cafe',     'owner@example.net',          '+60 00-0000 0106', 'ACTIVE',   'New cafe fit-out. Mood board in progress.', 21),
    ('Ethan Lim',              'ethan.lim@example.com',      '+60 00-0000 0107', 'ACTIVE',   'Bedroom and study redesign. Deposit invoiced.', 30),
    ('Green Ridge Co-working', 'hello@example.org',          NULL,               'LEAD',     'Needs quiet booths for 40 desks. Decision expected this month.', 6),
    ('Farah Aziz',             'farah.aziz@example.com',     '+60 00-0000 0109', 'ACTIVE',   'Full terrace house renovation. Site safety check scheduled.', 75),
    ('Hilltop Homestay',       'stay@example.net',           NULL,               'LEAD',     'Enquiry about refreshing four guest rooms.', 2),
    ('Ravi Chandran',          'ravi.chandran@example.com',  NULL,               'INACTIVE', 'Paused the project for budget reasons.', 120),
    ('Studio Ninefold',        'projects@example.com',       '+60 00-0000 0112', 'ACTIVE',   'Architecture partner. Shares lighting and electrical plans.', 90)
  ) AS c(name, email, phone, status, notes, age);

  -- 15 standalone tasks. due = days from today; done = days since completion; age = days since creation.
  INSERT INTO tasks (organization_id, title, description, status, priority, due_date, assigned_to,
                     created_by, completed_at, created_at, updated_at)
  SELECT v_org, t.title, t.description, t.status, t.priority,
         CASE WHEN t.due IS NULL THEN NULL ELSE v_today + t.due END,
         CASE t.who WHEN 'owner' THEN p_user_id WHEN 'admin' THEN v_admin
                    WHEN 'member1' THEN v_member1 WHEN 'member2' THEN v_member2 END,
         p_user_id,
         CASE WHEN t.done IS NULL THEN NULL ELSE now() - make_interval(days => t.done) END,
         now() - make_interval(days => t.age),
         now() - make_interval(days => coalesce(t.done, least(t.age, 1)))
  FROM (VALUES
    ('Send revised quote to Arjun Pillai',              'Include the cheaper flooring option he asked about.',            'TODO',        'HIGH',   -2,   'owner',   NULL::int, 6),
    ('Order fabric samples for Mei Ling',               'Three linen options for the living room curtains.',             'IN_PROGRESS', 'MEDIUM',  3,   'member1', NULL,      5),
    ('Measure Lakeside Dental waiting room',            'Confirm wall lengths and socket positions.',                     'DONE',        'MEDIUM', -5,   'member2', 4,         12),
    ('Follow up with Green Ridge Co-working',           'Share the quiet booth brochure and ask for a site visit.',       'TODO',        'MEDIUM',  1,   'admin',   NULL,      3),
    ('Prepare mood board for Pine & Pebble Cafe',       'Warm timber, terrazzo and plenty of plants.',                    'IN_PROGRESS', 'HIGH',    5,   'member1', NULL,      8),
    ('Confirm contractor schedule for Mont Kiara condo', 'Electrical work must finish before the carpenter starts.',      'TODO',        'URGENT', -1,   'admin',   NULL,      7),
    ('Update supplier price list',                      'Paint and tile prices changed this month.',                      'TODO',        'LOW',    14,   NULL,      NULL,      2),
    ('Invoice Ethan Lim for deposit',                   '30% deposit as agreed in the contract.',                         'DONE',        'HIGH',   -3,   'owner',   2,         10),
    ('Book photographer for finished projects',         'Hartono house and Lakeside Dental phase 1.',                     'TODO',        'LOW',    10,   'member2', NULL,      4),
    ('Review lighting plan with Studio Ninefold',       'Check fixture counts against the budget.',                       'IN_PROGRESS', 'MEDIUM',  2,   'admin',   NULL,      9),
    ('Reply to Hilltop Homestay enquiry',               'Send portfolio and ask for room photos.',                        'TODO',        'HIGH',   -4,   'member1', NULL,      5),
    ('Reorder paint swatches',                          'Running low on the neutral range.',                              'DONE',        'LOW',   -10,   'member2', 9,         14),
    ('Draft monthly social media post',                 'Before and after photos from the Ethan Lim project.',           'IN_PROGRESS', 'LOW',     7,   'owner',   NULL,      3),
    ('Check site safety for Farah Aziz renovation',     'Scaffolding and wiring walkthrough with the contractor.',        'IN_PROGRESS', 'URGENT',  0,   'admin',   NULL,      6),
    ('Archive Hartono project files',                   'Move drawings and invoices to the archive folder.',              'DONE',        'LOW',   -20,   'member1', 15,        25)
  ) AS t(title, description, status, priority, due, who, done, age);

  -- Workflows and their ordered steps.
  INSERT INTO workflows (id, organization_id, name, description, status, created_by, created_at, updated_at) VALUES
    (v_wf_onboard,  v_org, 'New client onboarding',      'From first call to project kick-off.',                 'ACTIVE', p_user_id, now() - interval '50 days', now() - interval '45 days'),
    (v_wf_supplier, v_org, 'Monthly supplier review',    'Keep prices, quality and delivery times in check.',    'ACTIVE', p_user_id, now() - interval '20 days', now() - interval '20 days'),
    (v_wf_handover, v_org, 'Project handover checklist', 'Close a project cleanly and collect a testimonial.',   'DRAFT',  p_user_id, now() - interval '3 days',  now() - interval '3 days');

  INSERT INTO workflow_steps (workflow_id, organization_id, step_order, title, description, priority, due_in_days, assigned_to)
  SELECT s.wf, v_org, s.ord, s.title, s.description, s.priority, s.due,
         CASE s.who WHEN 'owner' THEN p_user_id WHEN 'admin' THEN v_admin
                    WHEN 'member1' THEN v_member1 WHEN 'member2' THEN v_member2 END
  FROM (VALUES
    (v_wf_onboard,  1, 'Discovery call',                    'Understand goals, budget and timeline.',            'HIGH',   0,  'owner'),
    (v_wf_onboard,  2, 'Site measurement',                  'Measure the space and take reference photos.',      'MEDIUM', 3,  'member2'),
    (v_wf_onboard,  3, 'Concept mood board',                'Share two style directions for feedback.',          'MEDIUM', 7,  'member1'),
    (v_wf_onboard,  4, 'Quote and contract',                'Send the quote and contract for signature.',        'HIGH',   10, 'admin'),
    (v_wf_onboard,  5, 'Kick-off meeting',                  'Agree the schedule and first milestones.',          'MEDIUM', 14, 'owner'),
    (v_wf_supplier, 1, 'Collect supplier invoices',         'Gather all invoices from the past month.',          'MEDIUM', 0,  'member2'),
    (v_wf_supplier, 2, 'Compare prices with last month',    'Flag any increase above 5%.',                       'MEDIUM', 2,  'admin'),
    (v_wf_supplier, 3, 'Flag late deliveries',              'List suppliers that missed agreed dates.',          'HIGH',   3,  'member1'),
    (v_wf_supplier, 4, 'Approve next month orders',         'Confirm quantities and send purchase orders.',      'HIGH',   5,  'owner'),
    (v_wf_handover, 1, 'Final walkthrough with client',     'Walk the site together and note any issues.',      'HIGH',   0,  'owner'),
    (v_wf_handover, 2, 'Fix snag list items',               'Resolve every item noted in the walkthrough.',      'MEDIUM', 5,  'member1'),
    (v_wf_handover, 3, 'Collect testimonial and photos',    'Ask for a short review and book the photographer.', 'LOW',    7,  'member2')
  ) AS s(wf, ord, title, description, priority, due, who);

  -- Two completed runs of the onboarding workflow (30 and 14 days ago): 5 DONE tasks each.
  FOREACH v_days_ago IN ARRAY ARRAY[30, 14] LOOP
    v_run := gen_random_uuid();
    v_started := now() - make_interval(days => v_days_ago);
    INSERT INTO workflow_runs (id, organization_id, workflow_id, started_by, started_at)
    VALUES (v_run, v_org, v_wf_onboard, p_user_id, v_started);

    -- Task ids are generated up front (MATERIALIZED, evaluated once) so each task can be
    -- linked back to the step it came from.
    WITH planned AS MATERIALIZED (
      SELECT s.id AS step_id, gen_random_uuid() AS task_id, s.title, s.description, s.priority,
             s.due_in_days, s.assigned_to
      FROM workflow_steps s
      WHERE s.workflow_id = v_wf_onboard
    ), new_tasks AS (
      INSERT INTO tasks (id, organization_id, title, description, status, priority, due_date, assigned_to,
                         created_by, completed_at, created_at, updated_at)
      SELECT p.task_id, v_org, p.title, p.description, 'DONE', p.priority,
             (v_started AT TIME ZONE 'Asia/Kuala_Lumpur')::date + p.due_in_days,
             p.assigned_to, p_user_id,
             least(v_started + make_interval(days => p.due_in_days), now() - interval '1 hour'),
             v_started,
             least(v_started + make_interval(days => p.due_in_days), now() - interval '1 hour')
      FROM planned p
      RETURNING id
    )
    INSERT INTO workflow_run_tasks (workflow_run_id, workflow_step_id, task_id)
    SELECT v_run, p.step_id, p.task_id
    FROM planned p
    JOIN new_tasks n ON n.id = p.task_id;
  END LOOP;

  RETURN v_org;
END $$;

-- ---------------------------------------------------------------------------
-- cleanup_expired() -- run by the cron trigger every 6 hours, as ONE statement:
--   SELECT * FROM cleanup_expired();
-- A function call runs in a single transaction: either everything below happens or nothing.
-- Order matters because organizations.created_by, tasks.created_by, workflows.created_by,
-- workflow_runs.started_by and member_invitations.invited_by do NOT cascade.
-- ---------------------------------------------------------------------------
CREATE FUNCTION cleanup_expired(p_now timestamptz DEFAULT now())
RETURNS TABLE (
  deleted_demo_organizations integer,
  deleted_demo_users integer,
  deleted_sessions integer,
  deleted_idempotency_keys integer,
  deleted_ai_usage_rows integer
)
LANGUAGE plpgsql AS $$
DECLARE
  v_orgs integer; v_users integer; v_sessions integer; v_keys integer; v_usage integer;
BEGIN
  -- 1. Expired demo workspaces. Cascades to memberships, customers, tasks, workflows,
  --    steps, runs, run tasks, invitations and idempotency keys.
  DELETE FROM organizations o WHERE o.is_demo AND o.demo_expires_at <= p_now;
  GET DIAGNOSTICS v_orgs = ROW_COUNT;

  -- 2. Expired demo users that nothing references any more (their sessions cascade).
  --    The NOT EXISTS guards mean a leftover reference postpones that one user to the
  --    next run instead of failing the whole cleanup.
  DELETE FROM app_users u
  WHERE u.is_demo AND u.demo_expires_at <= p_now
    AND NOT EXISTS (SELECT 1 FROM organizations o      WHERE o.created_by = u.id)
    AND NOT EXISTS (SELECT 1 FROM tasks t              WHERE t.created_by = u.id)
    AND NOT EXISTS (SELECT 1 FROM workflows w          WHERE w.created_by = u.id)
    AND NOT EXISTS (SELECT 1 FROM workflow_runs r      WHERE r.started_by = u.id)
    AND NOT EXISTS (SELECT 1 FROM member_invitations i WHERE i.invited_by = u.id);
  GET DIAGNOSTICS v_users = ROW_COUNT;

  -- 3. Expired sessions of everyone else.
  DELETE FROM sessions s WHERE s.expires_at <= p_now OR s.absolute_expires_at <= p_now;
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  -- 4. Housekeeping: idempotency keys older than 7 days, AI counters older than 35 days.
  DELETE FROM idempotency_keys k WHERE k.created_at <= p_now - interval '7 days';
  GET DIAGNOSTICS v_keys = ROW_COUNT;
  DELETE FROM ai_usage a WHERE a.day < (p_now AT TIME ZONE 'UTC')::date - 35;
  GET DIAGNOSTICS v_usage = ROW_COUNT;

  RETURN QUERY SELECT v_orgs, v_users, v_sessions, v_keys, v_usage;
END $$;
