-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua');
DO $$
DECLARE
  bad int;
BEGIN
  ASSERT (SELECT max_exp_years IS NULL FROM user_profiles WHERE id = 'ua'), 'an account starts without a choice';
  UPDATE user_profiles SET max_exp_years = 2 WHERE id = 'ua';
  UPDATE user_profiles SET max_exp_years = 99 WHERE id = 'ua';
  UPDATE user_profiles SET max_exp_years = NULL WHERE id = 'ua';
  FOREACH bad IN ARRAY ARRAY[-1, 100] LOOP
    BEGIN
      UPDATE user_profiles SET max_exp_years = bad WHERE id = 'ua';
      RAISE EXCEPTION 'accepted: %', bad;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
END $$;
ROLLBACK;
