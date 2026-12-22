-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua');
INSERT INTO saved_searches (user_id, name) VALUES ('ua', 'defaults');
INSERT INTO saved_searches (user_id, name, max_years, remote, visa, pay_floor, pay_currency, ai_only)
  VALUES ('ua', 'all set', NULL, 'anywhere', true, 1000000, 'INR', true);
DO $$
DECLARE
  bad text;
BEGIN
  ASSERT (SELECT max_years = 2 AND remote = 'any' AND NOT visa AND pay_floor IS NULL AND pay_currency IS NULL AND NOT ai_only
          FROM saved_searches WHERE name = 'defaults'), 'a search starts at 2 years with the other filters off';
  ASSERT (SELECT max_years IS NULL FROM saved_searches WHERE name = 'all set'), 'no maximum can be chosen';
  FOREACH bad IN ARRAY ARRAY[
    'max_years = 21', 'max_years = -1', 'remote = ''office''', 'remote = NULL', 'pay_floor = 0, pay_currency = ''INR''',
    'pay_floor = 5000', 'pay_currency = ''INR''', 'pay_floor = 5000, pay_currency = ''rupees'''
  ] LOOP
    BEGIN
      EXECUTE 'UPDATE saved_searches SET ' || bad || ' WHERE name = ''defaults''';
      RAISE EXCEPTION 'accepted: %', bad;
    EXCEPTION WHEN check_violation OR not_null_violation THEN NULL;
    END;
  END LOOP;
END $$;
ROLLBACK;
