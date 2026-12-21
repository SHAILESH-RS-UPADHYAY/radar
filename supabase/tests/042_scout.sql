-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
INSERT INTO saved_searches (user_id, name, terms) VALUES ('ua', 'AI', '{ai engineer}'), ('ub', 'B', '{x}');
DO $$
BEGIN
  BEGIN
    INSERT INTO saved_searches (user_id, name, min_score) VALUES ('ua', 'bad', 150);
    ASSERT false, 'a score above 100 is refused';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$ BEGIN ASSERT (SELECT count(*) = 1 FROM saved_searches), 'ua reads only its own searches'; END $$;
ROLLBACK;
