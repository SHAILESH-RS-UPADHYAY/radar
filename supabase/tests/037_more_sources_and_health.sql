-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO companies (id, name, careers_url, ats_provider, ats_identifier, category, is_active) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'Naukri Email Alerts', 'https://www.naukri.com/', 'naukri_email', NULL, 'Board', true),
  ('00000000-0000-0000-0000-0000000000a2', 'Acme', 'https://acme.keka.com/careers', 'keka', 'acme', 'Startup', true),
  ('00000000-0000-0000-0000-0000000000a3', 'Gone', 'https://acme.keka.com/careers', 'keka', 'gone', 'Startup', false);
INSERT INTO scrape_logs (company_id, status, jobs_found, error_message, scraped_at) VALUES
  ('00000000-0000-0000-0000-0000000000a2', 'success', 4, NULL, now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000a2', 'failed', 0, 'HTTP 503', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-0000000000a2', 'failed', 0, 'too old to count', now() - interval '30 days');

DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM source_health() WHERE provider = 'keka';
  ASSERT r.boards = 2 AND r.active = 1, 'boards and active boards';
  ASSERT r.reads = 2 AND r.failed = 1 AND r.jobs_found = 4, 'only the last 7 days are counted';
  ASSERT r.last_error = 'HTTP 503', 'the newest error';
  ASSERT r.last_ok < r.last_failed, 'last good read and last failure';
  SELECT * INTO r FROM source_health() WHERE provider = 'naukri_email';
  ASSERT r.boards = 1 AND r.reads = 0 AND r.last_ok IS NULL, 'a source never read shows zero reads';
  BEGIN
    INSERT INTO companies (name, careers_url, ats_provider, category) VALUES ('X', 'https://x', 'not_a_source', 'Board');
    ASSERT false, 'an unknown source name is refused';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM source_health();
  ASSERT false, 'a signed-in account must not call source_health';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
ROLLBACK;
