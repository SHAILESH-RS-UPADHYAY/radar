-- 038: plans (batch 08, phase 6) and row level security for every table that holds one account's data.
--   * user_profiles.plan: free | overclock | admin. The app reads it only with the `plans` flag on; admin also
--     follows RADAR_ADMIN_EMAIL, whatever is stored here.
--   * The app talks to the database with the service role, which passes RLS; these policies are the second wall,
--     so a signed-in client key can only ever read its own rows. gmail_links (OAuth tokens) gets no policy at all:
--     nobody but the service role reads it.

ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'free'
  CHECK (plan IN ('free', 'overclock', 'admin'));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tailored_resumes', 'ops_events', 'apply_queue', 'coach_notes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_own_read', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (user_id = radar_uid())', t || '_own_read', t);
  END LOOP;
END $$;

-- RADAR never writes user_profiles from a client key (every write is a server route), and a client that could would
-- be able to set its own plan: the 001 write policies go. Reading your own profile stays (001).
DROP POLICY IF EXISTS "Users can update own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON user_profiles;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand):
-- DROP POLICY IF EXISTS tailored_resumes_own_read ON tailored_resumes;
-- DROP POLICY IF EXISTS ops_events_own_read ON ops_events;
-- DROP POLICY IF EXISTS apply_queue_own_read ON apply_queue;
-- DROP POLICY IF EXISTS coach_notes_own_read ON coach_notes;
-- CREATE POLICY "Users can update own profile"
--   ON user_profiles FOR UPDATE USING (id = current_setting('request.jwt.claims')::json->>'sub');
-- CREATE POLICY "Users can insert own profile"
--   ON user_profiles FOR INSERT WITH CHECK (id = current_setting('request.jwt.claims')::json->>'sub');
-- ALTER TABLE user_profiles DROP COLUMN IF EXISTS plan;
-- NOTIFY pgrst, 'reload schema';
