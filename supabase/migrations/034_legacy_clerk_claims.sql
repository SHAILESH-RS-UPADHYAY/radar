-- Clerk dev → production: each dev user's data waits here until the same person signs in on production.
-- One row per old dev profile, filled once from the dev Clerk instance with VERIFIED primary emails only.
-- claimed_by/claimed_at double as the claim log and the "already claimed" marker.
CREATE TABLE IF NOT EXISTS legacy_clerk_users (
  old_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  claimed_by TEXT,
  claimed_at TIMESTAMPTZ
);
ALTER TABLE legacy_clerk_users ENABLE ROW LEVEL SECURITY; -- no policies: only the service role reads it

-- Move one old profile and everything keyed to it onto p_new, in this one transaction.
-- Returns: claimed | no_match | already_claimed | conflict.
CREATE OR REPLACE FUNCTION claim_legacy_profile(p_new TEXT, p_email TEXT) RETURNS TEXT
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  l legacy_clerk_users%ROWTYPE;
BEGIN
  SELECT * INTO l FROM legacy_clerk_users WHERE email = p_email FOR UPDATE; -- exact match, row locked
  IF NOT FOUND THEN RETURN 'no_match'; END IF;
  IF l.claimed_by IS NOT NULL THEN RETURN 'already_claimed'; END IF;
  IF l.old_id = p_new OR NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = l.old_id) THEN RETURN 'no_match'; END IF;
  -- A new profile with a resume is real data: never overwrite it. An empty stub is dropped (cascades its stub rows).
  IF EXISTS (SELECT 1 FROM user_profiles WHERE id = p_new AND resume_text IS NOT NULL) THEN RETURN 'conflict'; END IF;
  DELETE FROM user_profiles WHERE id = p_new;

  CREATE TEMP TABLE claim_p ON COMMIT DROP AS SELECT * FROM user_profiles WHERE id = l.old_id;
  UPDATE claim_p SET id = p_new;
  INSERT INTO user_profiles SELECT * FROM claim_p;
  DROP TABLE claim_p;
  UPDATE match_scores         SET user_id = p_new WHERE user_id = l.old_id;
  UPDATE ops_events           SET user_id = p_new WHERE user_id = l.old_id;
  UPDATE apply_queue          SET user_id = p_new WHERE user_id = l.old_id;
  UPDATE tailored_resumes     SET user_id = p_new WHERE user_id = l.old_id;
  UPDATE user_dream_companies SET user_id = p_new WHERE user_id = l.old_id;
  UPDATE coach_notes          SET user_id = p_new WHERE user_id = l.old_id;
  UPDATE gmail_links          SET user_id = p_new WHERE user_id = l.old_id;
  UPDATE source_state SET source = 'alert-owner:' || p_new WHERE source = 'alert-owner:' || l.old_id;
  DELETE FROM user_profiles WHERE id = l.old_id;
  UPDATE legacy_clerk_users SET claimed_by = p_new, claimed_at = now() WHERE old_id = l.old_id;
  RETURN 'claimed';
END $$;

-- PostgREST exposes public functions: only the server (service role) may call this one.
REVOKE ALL ON FUNCTION claim_legacy_profile(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_legacy_profile(TEXT, TEXT) TO service_role;
NOTIFY pgrst, 'reload schema';
