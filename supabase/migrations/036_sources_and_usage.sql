-- Per-account source settings and a daily usage meter (2026-12-21). Apply after 035. Add-only.
-- Until it is applied, JSearch keeps its old fixed searches and the Settings section stays hidden.

-- Who is asking, from the signed token PostgREST received. Null for the service role and for no token at all.
CREATE OR REPLACE FUNCTION radar_uid()
RETURNS text
LANGUAGE sql
STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub' $$;

-- 1. What each account wants from a source that takes search terms (JSearch first).
CREATE TABLE IF NOT EXISTS user_sources (
  user_id text NOT NULL REFERENCES user_profiles (id) ON DELETE CASCADE,
  source text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  settings jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, source)
);
ALTER TABLE user_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_sources_own ON user_sources;
CREATE POLICY user_sources_own ON user_sources
  FOR ALL TO authenticated
  USING (user_id = (SELECT radar_uid()))
  WITH CHECK (user_id = (SELECT radar_uid()));

-- 2. How many times an account did a counted thing on a day (UTC). The row with user_id '*' is everyone's total.
CREATE TABLE IF NOT EXISTS usage_daily (
  user_id text NOT NULL,
  action text NOT NULL,
  day date NOT NULL,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (user_id, action, day)
);
ALTER TABLE usage_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS usage_daily_own ON usage_daily;
CREATE POLICY usage_daily_own ON usage_daily
  FOR SELECT TO authenticated
  USING (user_id = (SELECT radar_uid()));

-- 3. Take n from today's allowance, for the account and for everyone, or take nothing. Both rows are locked in the
--    same order by every caller, so two runs at once cannot both pass the last unit. A null cap means no cap.
CREATE OR REPLACE FUNCTION take_usage(uid text, act text, user_cap int DEFAULT NULL, total_cap int DEFAULT NULL, n int DEFAULT 1)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'utc')::date;
  mine int;
  everyone int;
BEGIN
  IF uid IS NULL OR uid = '*' OR n < 1 THEN
    RAISE EXCEPTION 'take_usage: a real account and n >= 1 are needed';
  END IF;
  INSERT INTO usage_daily (user_id, action, day) VALUES (uid, act, today), ('*', act, today) ON CONFLICT DO NOTHING;
  SELECT count INTO mine FROM usage_daily WHERE user_id = uid AND action = act AND day = today FOR UPDATE;
  SELECT count INTO everyone FROM usage_daily WHERE user_id = '*' AND action = act AND day = today FOR UPDATE;
  IF (user_cap IS NOT NULL AND mine + n > user_cap) OR (total_cap IS NOT NULL AND everyone + n > total_cap) THEN
    RETURN false;
  END IF;
  UPDATE usage_daily SET count = count + n WHERE action = act AND day = today AND user_id IN (uid, '*');
  RETURN true;
END $$;

REVOKE EXECUTE ON FUNCTION take_usage(text, text, int, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION take_usage(text, text, int, int, int) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK
-- DROP FUNCTION IF EXISTS take_usage(text, text, int, int, int);
-- DROP TABLE IF EXISTS usage_daily;
-- DROP TABLE IF EXISTS user_sources;
-- DROP FUNCTION IF EXISTS radar_uid();
-- NOTIFY pgrst, 'reload schema';
