-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id, flags) VALUES ('ua', '{jsearch}'), ('ub', '{}');
DO $$
BEGIN
  ASSERT (SELECT count(*) = 1 FROM user_profiles WHERE flags @> '{jsearch}'), 'one account has jsearch switched on';
  ASSERT (SELECT plan_requested_at IS NULL FROM user_profiles WHERE id = 'ub'), 'no request by default';
END $$;
ROLLBACK;
