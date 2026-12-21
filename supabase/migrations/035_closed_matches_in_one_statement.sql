-- Closed-job cleanup and the Vault read stop scanning every match (2026-12-21).
-- Apply after 034. Add-only. Until it is applied the app keeps its old reads (src/lib/pipeline/verify.ts falls back).
--
-- Measured on a copy with 120,000 jobs and 200,000 matches (scripts/perf):
--   · retireClosedMatches read every new and saved match of every account (108,782 rows) and looked up each one's
--     job, 224,521 buffers, to find 600 rows. That read is the "[VERIFY] closed-match cleanup skipped: statement
--     timeout" in the log, and it grows with every account.
--   · reviveReopenedMatches walked every retired match the same way, 65,612 buffers.
--   · The Vault was read in OFFSET pages ordered by id: 157,000 buffers for 4,652 rows.

-- 1. The Vault and your applications are read a page at a time after the last id read.
CREATE INDEX IF NOT EXISTS idx_match_user_status_id ON match_scores (user_id, status, id);

-- 2. A job with an end date is closed when the date passes (closeExpired in src/lib/pipeline/scrape.ts).
CREATE INDEX IF NOT EXISTS idx_jobs_expires ON jobs (expires_at) WHERE is_active AND expires_at IS NOT NULL;

-- 3. Matches in Discovery or a Vault whose posting closed leave both lists in one statement. "Your finds" (pages
--    added with the extension) are kept off the feed on purpose and are never retired. Applied matches stay.
--    ponytail: one pass over the new and saved matches; a trigger on jobs.is_active when that table passes a few
--    million rows.
CREATE OR REPLACE FUNCTION retire_closed_matches(uid text DEFAULT NULL)
RETURNS integer
LANGUAGE sql
SET search_path = public
AS $$
  WITH gone AS (
    UPDATE match_scores m
       SET status = 'dismissed', retired_at = now(), retired_from = m.status
      FROM jobs j
      JOIN companies c ON c.id = j.company_id
     WHERE j.id = m.job_id
       AND NOT j.is_active
       AND c.name <> 'Your finds'
       AND m.status IN ('new', 'saved')
       AND (uid IS NULL OR m.user_id = uid)
    RETURNING 1
  )
  SELECT count(*)::int FROM gone;
$$;

-- 4. Matches RADAR hid whose posting is open again go back where they were. The open jobs are read once and hashed:
--    joined row by row, 30,995 retired matches cost 126,942 buffers to find none to restore; this way it is 6,917.
CREATE OR REPLACE FUNCTION revive_reopened_matches(uid text DEFAULT NULL)
RETURNS integer
LANGUAGE sql
SET search_path = public
AS $$
  WITH open AS MATERIALIZED (SELECT id FROM jobs WHERE is_active),
  back AS (
    UPDATE match_scores m
       SET status = coalesce(m.retired_from, 'new'), retired_at = NULL, retired_from = NULL
      FROM open
     WHERE open.id = m.job_id
       AND m.status = 'dismissed'
       AND m.retired_at IS NOT NULL
       AND coalesce(m.retired_from, 'new') IN ('new', 'saved')
       AND (uid IS NULL OR m.user_id = uid)
    RETURNING 1
  )
  SELECT count(*)::int FROM back;
$$;

REVOKE EXECUTE ON FUNCTION retire_closed_matches(text), revive_reopened_matches(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION retire_closed_matches(text), revive_reopened_matches(text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK
-- DROP FUNCTION IF EXISTS retire_closed_matches(text);
-- DROP FUNCTION IF EXISTS revive_reopened_matches(text);
-- DROP INDEX IF EXISTS idx_jobs_expires;
-- DROP INDEX IF EXISTS idx_match_user_status_id;
-- NOTIFY pgrst, 'reload schema';
