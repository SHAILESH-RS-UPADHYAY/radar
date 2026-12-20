-- Move one user's rows. Usage: psql -v old=... -v new=... -f remap.sql   (rollback = same file with old/new swapped)
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('m.old', :'old', true), set_config('m.new', :'new', true);
-- Stop if the source is missing or the target already holds real data.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = current_setting('m.old')) THEN RAISE EXCEPTION 'old profile missing'; END IF;
  IF EXISTS (SELECT 1 FROM user_profiles WHERE id = current_setting('m.new') AND resume_text IS NOT NULL) THEN RAISE EXCEPTION 'new id already has a real profile'; END IF;
END $$;
DELETE FROM user_profiles WHERE id = :'new';            -- empty onboarding stub only (checked above); cascades its stub rows
CREATE TEMP TABLE p ON COMMIT DROP AS SELECT * FROM user_profiles WHERE id = :'old';
UPDATE p SET id = :'new';
INSERT INTO user_profiles SELECT * FROM p;
UPDATE match_scores         SET user_id = :'new' WHERE user_id = :'old';
UPDATE ops_events           SET user_id = :'new' WHERE user_id = :'old';
UPDATE apply_queue          SET user_id = :'new' WHERE user_id = :'old';
UPDATE tailored_resumes     SET user_id = :'new' WHERE user_id = :'old';
UPDATE user_dream_companies SET user_id = :'new' WHERE user_id = :'old';
UPDATE coach_notes          SET user_id = :'new' WHERE user_id = :'old';
UPDATE gmail_links          SET user_id = :'new' WHERE user_id = :'old';
UPDATE source_state SET source = 'alert-owner:' || :'new' WHERE source = 'alert-owner:' || :'old';
DELETE FROM user_profiles WHERE id = :'old';
COMMIT;
