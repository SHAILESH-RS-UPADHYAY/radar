-- Run by scripts/test-migrations.sh on the throwaway Postgres.
-- Keys saved under 039 (supabase/tests/before/048_ai_providers.sql): still there, Gemini first, switched on.
DO $$
BEGIN
  ASSERT (SELECT array_agg(provider || ':' || key_enc ORDER BY priority) FROM user_ai_keys WHERE user_id = 'old')
    = ARRAY['gemini:sealed-g', 'anthropic:sealed-a'], 'the old keys keep their order';
  ASSERT (SELECT bool_and(enabled AND model IS NULL AND NOT pin_tailor AND NOT pin_quick) FROM user_ai_keys
    WHERE user_id = 'old'), 'the old keys are on, with no model or pin chosen';
END $$;
DELETE FROM user_profiles WHERE id = 'old';

-- Everything from here on is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
INSERT INTO user_ai_keys (user_id, provider, key_enc, last4, priority, pin_tailor) VALUES
  ('ua', 'groq', 's1', '1111', 0, true),
  ('ua', 'groq', 's2', '2222', 1, false),
  ('ub', 'openai', 's3', '3333', 0, true);
INSERT INTO user_ai_keys (user_id, provider, key_enc, last4, priority, label, base_url, model)
  VALUES ('ua', 'custom', 's4', '4444', 2, 'My server', 'https://llm.example.com/v1', 'qwen3');

DO $$
DECLARE bad text;
BEGIN
  FOREACH bad IN ARRAY ARRAY[
    -- a custom server without an address, over plain http, or without a model; a built-in provider with an address
    $q$INSERT INTO user_ai_keys (user_id, provider, key_enc, last4, label, model) VALUES ('ua', 'custom', 's', 'x', 'n', 'm')$q$,
    $q$INSERT INTO user_ai_keys (user_id, provider, key_enc, last4, label, base_url, model) VALUES ('ua', 'custom', 's', 'x', 'n', 'http://llm.example.com', 'm')$q$,
    $q$INSERT INTO user_ai_keys (user_id, provider, key_enc, last4, label, base_url) VALUES ('ua', 'custom', 's', 'x', 'n', 'https://llm.example.com')$q$,
    $q$INSERT INTO user_ai_keys (user_id, provider, key_enc, last4, base_url) VALUES ('ua', 'groq', 's', 'x', 'https://evil.example.com')$q$,
    $q$INSERT INTO user_ai_keys (user_id, provider, key_enc, last4) VALUES ('ua', 'someone-else', 's', 'x')$q$
  ] LOOP
    BEGIN
      EXECUTE bad;
      ASSERT false, 'accepted: ' || bad;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  BEGIN
    UPDATE user_ai_keys SET pin_tailor = true WHERE user_id = 'ua' AND last4 = '2222';
    ASSERT false, 'two keys pinned to one task';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;

-- A client key has no rights on the table (039's test). Were it granted some, the policy keeps it to its own rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON user_ai_keys TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$
BEGIN
  ASSERT (SELECT array_agg(last4 ORDER BY priority) FROM user_ai_keys) = ARRAY['1111', '2222', '4444'],
    'ua reads its own keys and not the key of ub';
  UPDATE user_ai_keys SET enabled = false WHERE last4 = '3333';
  ASSERT NOT FOUND, 'ua cannot change a key of ub';
  DELETE FROM user_ai_keys WHERE last4 = '3333';
  ASSERT NOT FOUND, 'ua cannot delete a key of ub';
  BEGIN
    INSERT INTO user_ai_keys (user_id, provider, key_enc, last4) VALUES ('ub', 'groq', 's', 'x');
    ASSERT false, 'ua saved a key for ub';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE user_ai_keys SET user_id = 'ub' WHERE last4 = '2222';
    ASSERT false, 'ua handed its key to ub';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE user_ai_keys SET enabled = false WHERE last4 = '2222';
  ASSERT FOUND, 'ua changes its own key';
  INSERT INTO user_ai_keys (user_id, provider, key_enc, last4) VALUES ('ua', 'mistral', 's', 'x');
END $$;
SELECT set_config('request.jwt.claims', '', true);
DO $$ BEGIN ASSERT (SELECT count(*) = 0 FROM user_ai_keys), 'nobody signed in reads nothing'; END $$;
ROLLBACK;
