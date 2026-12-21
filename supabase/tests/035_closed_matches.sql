-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO companies (id, name, careers_url, category) VALUES
  ('00000000-0000-0000-0000-0000000000c1', 'Acme', 'https://acme.example', 'Startup'),
  ('00000000-0000-0000-0000-0000000000c2', 'Your finds', 'https://example.com', 'Startup');
INSERT INTO jobs (id, company_id, external_id, title, apply_url, is_active, scraped_at) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', 'closed', 'Closed', 'https://acme.example/1', false, now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000c1', 'open', 'Open', 'https://acme.example/2', true, now()),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000c2', 'find', 'Find', 'https://example.com/3', false, now()),
  ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000c1', 'applied', 'Applied', 'https://acme.example/4', false, now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000000c1', 'plain', 'Plain', 'https://acme.example/5', true, now() - interval '60 days');
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
INSERT INTO match_scores (user_id, job_id, score, status) VALUES
  ('ua', '00000000-0000-0000-0000-0000000000a1', 80, 'new'),
  ('ub', '00000000-0000-0000-0000-0000000000a1', 80, 'saved'),
  ('ua', '00000000-0000-0000-0000-0000000000a2', 80, 'new'),
  ('ua', '00000000-0000-0000-0000-0000000000a3', 80, 'new'),
  ('ua', '00000000-0000-0000-0000-0000000000a4', 80, 'applied'),
  ('ub', '00000000-0000-0000-0000-0000000000a5', 80, 'new');

DO $$
DECLARE n int;
BEGIN
  -- One account only: the other account's match on the same closed job is left alone.
  ASSERT retire_closed_matches('ua') = 1, 'retires the one new match of ua on a closed job';
  ASSERT (SELECT status = 'saved' FROM match_scores WHERE user_id = 'ub' AND job_id = '00000000-0000-0000-0000-0000000000a1'), 'ub is untouched by a call for ua';
  ASSERT retire_closed_matches() = 1, 'the call for everyone retires ub''s saved match';
  ASSERT (SELECT retired_from = 'saved' AND retired_at IS NOT NULL AND status = 'dismissed'
            FROM match_scores WHERE user_id = 'ub' AND job_id = '00000000-0000-0000-0000-0000000000a1'), 'a retired match remembers where it was';
  ASSERT (SELECT status = 'applied' FROM match_scores WHERE job_id = '00000000-0000-0000-0000-0000000000a4'),
         'an application on a closed job is never retired';
  ASSERT (SELECT status = 'new' FROM match_scores WHERE job_id = '00000000-0000-0000-0000-0000000000a3'),
         'a page added with the extension is never retired';
  ASSERT (SELECT status = 'new' FROM match_scores WHERE job_id = '00000000-0000-0000-0000-0000000000a2'),
         'a match on an open job stays';
  ASSERT retire_closed_matches() = 0, 'a second run finds nothing';

  -- The posting reopens: both matches go back where they were.
  UPDATE jobs SET is_active = true WHERE id = '00000000-0000-0000-0000-0000000000a1';
  ASSERT revive_reopened_matches('ub') = 1, 'revives for one account';
  ASSERT (SELECT status = 'saved' AND retired_at IS NULL FROM match_scores WHERE user_id = 'ub' AND job_id = '00000000-0000-0000-0000-0000000000a1'), 'back in the Vault';
  ASSERT revive_reopened_matches() = 1, 'and for everyone';
  ASSERT (SELECT status = 'new' FROM match_scores WHERE user_id = 'ua' AND job_id = '00000000-0000-0000-0000-0000000000a1'),
         'back in Discovery';

  -- The prune of migration 026 deletes a closed job whose matches are plain, and never one with history: a job
  -- someone applied to, or one that sat in a Vault.
  UPDATE jobs SET is_active = false WHERE id IN ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a5');
  PERFORM retire_closed_matches();
  SELECT jobs INTO n FROM prune_closed_jobs('on', 300);
  ASSERT NOT EXISTS (SELECT 1 FROM jobs WHERE id = '00000000-0000-0000-0000-0000000000a5'),
         'a closed job with only plain matches is deleted';
  ASSERT EXISTS (SELECT 1 FROM jobs WHERE id = '00000000-0000-0000-0000-0000000000a1'), 'a job from a Vault is kept';
  ASSERT EXISTS (SELECT 1 FROM jobs WHERE id = '00000000-0000-0000-0000-0000000000a4'), 'an applied-to job is kept';
  ASSERT EXISTS (SELECT 1 FROM match_scores WHERE status = 'applied'), 'and so is the application';
END $$;
ROLLBACK;
