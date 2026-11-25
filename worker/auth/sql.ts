// SQL for authentication. Each constant is ONE statement = one HTTP round trip to Neon.
// Passwords are hashed and checked by pgcrypto inside Postgres (bcrypt cost 10), because
// bcrypt in JavaScript needs ~110-156 ms of CPU and Workers Free allows 10 ms per request.

/**
 * bcrypt hash (cost 10) of a random password that was generated once and thrown away.
 * Login checks against it when the email is unknown, so unknown emails cost the same as
 * wrong passwords and response time does not reveal which emails exist.
 */
export const DUMMY_BCRYPT_HASH = '$2a$10$jm3z3mkM2NTtMNuWwYumEeYGTUrrjvSDDGAx7cVn6ekP5Pz4/axRS';

/**
 * $1 email (normalized)  $2 password  $3 dummy hash  $4 new token hash
 * $5 previous token hash or null  $6 idle interval  $7 absolute interval
 * Always returns exactly one row; id is null when the credentials are wrong.
 */
export const LOGIN_SQL = `
WITH account AS MATERIALIZED (
  SELECT id, full_name, email, password_hash FROM app_users WHERE email = $1 AND NOT is_demo
), attempt AS MATERIALIZED (
  -- Exactly one crypt() per login: the real hash if the email exists, otherwise the dummy.
  SELECT crypt($2, coalesce((SELECT password_hash FROM account), $3)) AS hash
), verified AS MATERIALIZED (
  SELECT a.id, a.full_name, a.email FROM account a JOIN attempt t ON t.hash = a.password_hash
), replaced AS (
  DELETE FROM sessions WHERE token_hash = $5 AND EXISTS (SELECT 1 FROM verified)
), created AS (
  INSERT INTO sessions (token_hash, user_id, expires_at, absolute_expires_at)
  SELECT $4, v.id, now() + $6::interval, now() + $7::interval FROM verified v
  RETURNING user_id, expires_at
)
SELECT v.id, v.full_name, v.email, c.expires_at, user_workspaces_json(v.id) AS workspaces
FROM attempt                        -- outer side of the joins: always read, so crypt() always runs
LEFT JOIN verified v ON true
LEFT JOIN created c ON c.user_id = v.id`;

/**
 * $1 full name  $2 email (normalized)  $3 password  $4 token hash  $5 idle  $6 absolute
 * Returns no row when the email is already registered.
 */
export const REGISTER_SQL = `
WITH new_user AS (
  INSERT INTO app_users (full_name, email, password_hash)
  VALUES ($1, $2, crypt($3, gen_salt('bf', 10)))
  ON CONFLICT DO NOTHING
  RETURNING id, full_name, email
), created AS (
  INSERT INTO sessions (token_hash, user_id, expires_at, absolute_expires_at)
  SELECT $4, u.id, now() + $5::interval, now() + $6::interval FROM new_user u
  RETURNING user_id, expires_at
)
SELECT u.id, u.full_name, u.email, c.expires_at
FROM new_user u JOIN created c ON c.user_id = u.id`;

/**
 * $1 token hash  $2 idle interval  $3 refresh-after interval
 * Looks up a live session and, at most once per $3, slides its idle expiry forward
 * (never past the absolute expiry). One statement, and a write only when refreshing.
 */
export const LOAD_SESSION_SQL = `
WITH live AS (
  SELECT token_hash, user_id, expires_at, last_seen_at
  FROM sessions
  WHERE token_hash = $1 AND expires_at > now() AND absolute_expires_at > now()
), touched AS (
  UPDATE sessions s
     SET last_seen_at = now(), expires_at = least(now() + $2::interval, s.absolute_expires_at)
    FROM live l
   WHERE s.token_hash = l.token_hash AND l.last_seen_at < now() - $3::interval
  RETURNING s.expires_at
)
SELECT u.id, u.full_name, u.email, u.is_demo, u.demo_expires_at,
       coalesce((SELECT expires_at FROM touched), l.expires_at) AS expires_at,
       EXISTS (SELECT 1 FROM touched) AS refreshed
FROM live l JOIN app_users u ON u.id = l.user_id`;

export const LOGOUT_SQL = 'DELETE FROM sessions WHERE token_hash = $1';

export const WORKSPACES_SQL = 'SELECT user_workspaces_json($1) AS workspaces';

/** $1 token hash  $2 active-demo cap  $3 lifetime. No row = cap reached. */
export const START_DEMO_SQL =
  'SELECT r_user_id, r_full_name, r_email, r_expires_at, r_workspaces FROM start_demo($1, $2, $3::interval)';

export const RESET_DEMO_SQL = 'SELECT reset_demo($1) AS workspace_id';
