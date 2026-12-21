-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua');
INSERT INTO user_ai_keys (user_id, provider, key_enc, last4) VALUES ('ua', 'gemini', 'sealed', 'abcd');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$
BEGIN
  PERFORM 1 FROM user_ai_keys;
  ASSERT false, 'a client key must not read even its own sealed keys';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
ROLLBACK;
