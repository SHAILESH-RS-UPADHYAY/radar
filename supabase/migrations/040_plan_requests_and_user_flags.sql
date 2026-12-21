-- 040: the Overclock tier without payments (batch 08, phase 8). An account asks for Overclock (plan_requested_at),
-- the admin grants it on /admin/users, and can switch a feature on for one account (flags), on top of RADAR_FLAGS.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS plan_requested_at timestamptz;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS flags text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_user_profiles_flags ON user_profiles USING gin (flags);

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand):
-- DROP INDEX IF EXISTS idx_user_profiles_flags;
-- ALTER TABLE user_profiles DROP COLUMN IF EXISTS flags;
-- ALTER TABLE user_profiles DROP COLUMN IF EXISTS plan_requested_at;
-- NOTIFY pgrst, 'reload schema';
