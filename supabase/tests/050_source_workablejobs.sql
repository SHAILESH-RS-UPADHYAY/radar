-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
-- The row the seed adds for the board, and one of each older kind of source beside it.
INSERT INTO companies (name, careers_url, ats_provider, ats_identifier, category, is_active) VALUES
  ('Jobs by Workable', 'https://jobs.workable.com/', 'workablejobs', NULL, 'Board', true),
  ('Postman', 'https://apply.workable.com/postman/', 'workable', 'postman', 'Startup', true),
  ('Hasjob', 'https://hasjob.co/', 'hasjob', NULL, 'Board', true),
  ('Naukri Email Alerts', 'https://www.naukri.com/', 'naukri_email', NULL, 'Board', true);

DO $$
BEGIN
  ASSERT (SELECT count(*) FROM companies WHERE ats_provider = 'workablejobs') = 1, 'the board has its row';
  BEGIN
    INSERT INTO companies (name, careers_url, ats_provider, category) VALUES ('X', 'https://x', 'workable_jobs', 'Board');
    ASSERT false, 'a source name the list does not have is refused';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
ROLLBACK;
