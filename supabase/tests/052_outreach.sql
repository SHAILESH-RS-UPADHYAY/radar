-- 052: one row per act and account, each account reads its own rows only, and agent keys are read by the server alone.
BEGIN;
INSERT INTO user_profiles (id, email) VALUES ('oa', 'oa@x.io'), ('ob', 'ob@x.io');
INSERT INTO outreach_log (user_id, kind, dedupe_key) VALUES ('oa', 'linkedin_dm', 'dm:a'), ('ob', 'linkedin_dm', 'dm:a');
INSERT INTO agent_keys (user_id, name, key_hash, last4) VALUES ('oa', 'laptop', 'h1', 'abcd');
DO $$ BEGIN
  BEGIN
    INSERT INTO outreach_log (user_id, kind, dedupe_key) VALUES ('oa', 'linkedin_dm', 'dm:a');
    RAISE EXCEPTION 'the same act was logged twice';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO outreach_log (user_id, kind, dedupe_key) VALUES ('oa', 'pigeon', 'x');
    RAISE EXCEPTION 'an unknown kind was taken';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"oa"}';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) = 1 FROM outreach_log), 'oa reads only its own rows';
  ASSERT (SELECT count(*) = 0 FROM agent_keys), 'agent keys are not readable, not even your own';
END $$;
ROLLBACK;
