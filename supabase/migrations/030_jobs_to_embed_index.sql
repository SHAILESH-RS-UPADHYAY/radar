-- jobs_to_embed timed out (8 s): it ordered every open job without a vector by an EXISTS on match_scores, so
-- Postgres read and sorted all of them, descriptions included, before the LIMIT. Since 027 every scored job has a
-- match row, so "someone can see it" no longer picks anyone out. The newest open postings go first, read in order
-- from a partial index and stopping after max_count, so only those rows' descriptions are read. A job with no
-- posting date counts from when a source last listed it, so it is not left behind every dated one.
--
-- Apply after 027. CREATE INDEX CONCURRENTLY cannot run in a transaction: send the two statements one at a time.
-- A failed or cancelled build leaves an INVALID index that IF NOT EXISTS then skips. Check it before going on:
--   SELECT indisvalid FROM pg_index WHERE indexrelid = 'idx_jobs_active_posted'::regclass;
-- If false: DROP INDEX CONCURRENTLY idx_jobs_active_posted; and build it again.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_jobs_active_posted
  ON jobs ((coalesce(posted_at, scraped_at)) DESC NULLS LAST) WHERE is_active;

CREATE OR REPLACE FUNCTION jobs_to_embed(max_count int DEFAULT 100)
RETURNS TABLE (id uuid, title text, description text, skills text[], location text, company_name text)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT j.id, j.title, j.description, coalesce(j.skills, '{}'), j.location, coalesce(j.employer, c.name)
  FROM jobs j
  JOIN companies c ON c.id = j.company_id
  WHERE j.is_active AND NOT EXISTS (SELECT 1 FROM job_vectors v WHERE v.job_id = j.id)
  ORDER BY coalesce(j.posted_at, j.scraped_at) DESC NULLS LAST
  LIMIT least(max_count, 1000);
$$;
