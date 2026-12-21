-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
DO $$ BEGIN ASSERT (SELECT plan = 'free' FROM user_profiles WHERE id = 'ua'), 'new accounts are free'; END $$;
INSERT INTO coach_notes (user_id, kind, content) VALUES ('ua', 'prep', '{}'), ('ub', 'prep', '{}');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$
BEGIN
  ASSERT (SELECT count(*) = 1 FROM user_profiles), 'ua reads only its own profile';
  UPDATE user_profiles SET plan = 'admin' WHERE id = 'ua';
  ASSERT NOT FOUND, 'an account cannot change its own plan';
  ASSERT (SELECT count(*) = 0 FROM gmail_links), 'nobody reads gmail tokens with a client key';
  ASSERT (SELECT count(*) = 1 FROM coach_notes), 'ua reads its own note and not the note of ub';
END $$;
ROLLBACK;
