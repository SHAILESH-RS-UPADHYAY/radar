-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
INSERT INTO user_sources (user_id, source, enabled) VALUES ('ua', 'jsearch', true), ('ub', 'jsearch', true);

DO $$
BEGIN
  -- The allowance: 2 a day for one account, 3 a day for everyone.
  ASSERT take_usage('ua', 'jsearch', 2, 3), 'first unit';
  ASSERT take_usage('ua', 'jsearch', 2, 3), 'second unit';
  ASSERT NOT take_usage('ua', 'jsearch', 2, 3), 'the account is at its cap';
  ASSERT take_usage('ub', 'jsearch', 2, 3), 'another account still has room';
  ASSERT NOT take_usage('ub', 'jsearch', 2, 3), 'everyone together is at the total cap';
  ASSERT (SELECT count = 2 FROM usage_daily WHERE user_id = 'ua'), 'a refused take counts nothing';
  ASSERT (SELECT count = 3 FROM usage_daily WHERE user_id = '*'), 'the total row adds up';
  ASSERT take_usage('ub', 'other', NULL, NULL), 'no cap means no limit, and actions are counted apart';
END $$;

-- Row level security: an account sees and changes only its own rows.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$
BEGIN
  ASSERT (SELECT count(*) = 1 FROM user_sources), 'ua reads one row, its own';
  ASSERT (SELECT count(*) = 1 FROM usage_daily WHERE action = 'jsearch'), 'ua reads its own usage, not the total';
  UPDATE user_sources SET enabled = false WHERE user_id = 'ub';
  ASSERT NOT FOUND, 'ua cannot change the row of ub';
  BEGIN
    INSERT INTO user_sources (user_id, source) VALUES ('ub', 'other');
    ASSERT false, 'ua must not insert a row for ub';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM take_usage('ua', 'jsearch', 99, 99);
    ASSERT false, 'a signed-in account must not call take_usage itself';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('request.jwt.claims', '', true);
SET LOCAL ROLE anon;
DO $$
BEGIN
  ASSERT (SELECT count(*) = 0 FROM user_sources), 'no token, no rows';
  ASSERT (SELECT count(*) = 0 FROM usage_daily), 'no token, no usage';
END $$;
ROLLBACK;
