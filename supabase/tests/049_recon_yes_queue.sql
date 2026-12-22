-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
WITH c AS (INSERT INTO companies (name, careers_url, category) VALUES ('Acme', 'https://acme.example', 'Startup') RETURNING id),
  j AS (INSERT INTO jobs (company_id, external_id, title, apply_url) SELECT id, 'e1', 'Engineer', 'https://acme.example/1' FROM c RETURNING id),
  m AS (INSERT INTO match_scores (user_id, job_id, score) SELECT 'ua', id, 80 FROM j RETURNING id)
INSERT INTO scout_items (user_id, match_id) SELECT 'ua', id FROM m;
DO $$
BEGIN
  ASSERT (SELECT tailor_state IS NULL AND tailor_tries = 0 FROM scout_items), 'an item starts outside the queue';
  BEGIN
    UPDATE scout_items SET tailor_state = 'done';
    RAISE EXCEPTION 'accepted an unknown state';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE scout_items SET tailor_state = 'queued', tailor_at = now();
END $$;
-- Reading is still your own rows only, and nobody signed in may write the queue.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ub"}', true);
DO $$ BEGIN ASSERT (SELECT count(*) = 0 FROM scout_items), 'another account sees the queue'; END $$;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT tailor_state = 'queued' FROM scout_items), 'the owner reads it';
  UPDATE scout_items SET tailor_state = 'ready';
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 0, 'a signed-in browser wrote the queue';
END $$;
ROLLBACK;
