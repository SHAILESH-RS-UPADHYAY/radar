-- 021: job vectors move to their own narrow table in half precision, and closed jobs stop taking space.
--
-- Why (measured 2026-12-02): the database was at 487 MB of the 500 MB free quota, 395 MB of it the jobs table's
-- TOAST. A vector(768) is 3,080 bytes, past the 2 KB limit, so Postgres stored every one out of line: one pass over
-- 12,543 open jobs read 79,660 pages and took 10.6 s. A halfvec(768) is 1,544 bytes and stays in its row, five to a
-- page. The first space (`embedding`, llama-text-embed-v2 through Pinecone) had not been the active one since
-- 2026-10-28 and held 121 MB; 26,545 closed jobs kept their vectors and descriptions for good.
--
-- The file runs top to bottom on a fresh database. On the live one the part up to "-- Cutover" ran first (the
-- deployed code kept working), then the rest once the code reading job_vectors was live, then `VACUUM FULL jobs`.

CREATE TABLE IF NOT EXISTS job_vectors (
  job_id uuid PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  embedding halfvec(768) NOT NULL
);
-- Server only (the service role bypasses RLS); no policy on purpose, like source_state and apply_queue.
ALTER TABLE job_vectors ENABLE ROW LEVEL SECURITY;

-- match_scores.job_id had no index: every job delete scanned the whole table for its cascade.
CREATE INDEX IF NOT EXISTS idx_match_job ON match_scores (job_id);

-- What the old column holds (nothing to do once it is gone).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'jobs' AND column_name = 'embedding_v2') THEN
    EXECUTE 'INSERT INTO job_vectors (job_id, embedding)
             SELECT id, embedding_v2::halfvec(768) FROM jobs WHERE is_active AND embedding_v2 IS NOT NULL
             ON CONFLICT (job_id) DO NOTHING';
  END IF;
END $$;

-- A resume's similarity to every open job, as one row of two arrays in the same order: PostgREST returns at most
-- 1,000 rows, and one call replaces the 26 that job_similarity_v2 needed. No vector index, on purpose (see 013):
-- every open job is wanted, so the scan is exact. Past ~200k open jobs, think again.
CREATE OR REPLACE FUNCTION job_similarities(query_embedding vector(768))
RETURNS TABLE (ids uuid[], sims real[])
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce(array_agg(s.job_id), '{}'), coalesce(array_agg(s.sim), '{}')
  FROM (
    SELECT v.job_id, (1 - (v.embedding <=> query_embedding::halfvec(768)))::real AS sim
    FROM job_vectors v
    JOIN jobs j ON j.id = v.job_id
    WHERE j.is_active
  ) s;
$$;

-- Open jobs that still need a vector: the ones someone can see first, then the newest postings.
CREATE OR REPLACE FUNCTION jobs_to_embed(max_count int DEFAULT 100)
RETURNS TABLE (id uuid, title text, description text, skills text[], location text, company_name text)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT j.id, j.title, j.description, coalesce(j.skills, '{}'), j.location, coalesce(j.employer, c.name)
  FROM jobs j
  JOIN companies c ON c.id = j.company_id
  WHERE j.is_active AND NOT EXISTS (SELECT 1 FROM job_vectors v WHERE v.job_id = j.id)
  ORDER BY EXISTS (SELECT 1 FROM match_scores m WHERE m.job_id = j.id AND m.status IN ('saved', 'new')) DESC,
           j.posted_at DESC NULLS LAST
  LIMIT least(max_count, 1000);
$$;

-- Closed jobs give their space back in steps, by how long ago a source last listed them (scraped_at):
--   7 days   the vector goes (a job that reopens is embedded again by the backfill). Always.
-- Only with full_prune (the scrape passes it when RADAR_PRUNE_CLOSED=on), because these two cannot be undone:
--   14 days  the description goes, unless someone saved or applied to the job;
--   45 days  the row goes, unless a person acted on it: saved it, applied, or dismissed it themselves. A job RADAR
--            only hid because it closed is not worth keeping: after 45 days a reopened posting is a new one.
-- "Your finds" (pages added with the extension) are kept off the feed on purpose and never pruned.
DROP FUNCTION IF EXISTS prune_closed_jobs();
CREATE OR REPLACE FUNCTION prune_closed_jobs(
  full_prune boolean DEFAULT false, OUT vectors int, OUT descriptions int, OUT removed int
)
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  DELETE FROM job_vectors v USING jobs j
  WHERE j.id = v.job_id AND NOT j.is_active AND j.scraped_at < now() - interval '7 days';
  GET DIAGNOSTICS vectors = ROW_COUNT;
  descriptions := 0;
  removed := 0;
  IF NOT full_prune THEN
    RETURN;
  END IF;

  UPDATE jobs j SET description = NULL
  WHERE NOT j.is_active AND j.description IS NOT NULL AND j.scraped_at < now() - interval '14 days'
    AND j.company_id NOT IN (SELECT id FROM companies WHERE name = 'Your finds')
    AND NOT EXISTS (SELECT 1 FROM match_scores m WHERE m.job_id = j.id AND m.status IN ('saved', 'applied'));
  GET DIAGNOSTICS descriptions = ROW_COUNT;

  DELETE FROM jobs j
  WHERE NOT j.is_active AND j.scraped_at < now() - interval '45 days'
    AND j.company_id NOT IN (SELECT id FROM companies WHERE name = 'Your finds')
    AND NOT EXISTS (
      SELECT 1 FROM match_scores m
      WHERE m.job_id = j.id
        AND (m.status IN ('saved', 'applied') OR (m.status = 'dismissed' AND m.retired_at IS NULL))
    );
  GET DIAGNOSTICS removed = ROW_COUNT;
END $$;

-- A board that answered 404 on every read for a week (12 or more reads) is gone: the company moved ATS or closed.
-- About 130 such boards were asked four times a day. Its open jobs close by themselves after a month unseen.
CREATE OR REPLACE FUNCTION retire_dead_boards()
RETURNS int
LANGUAGE sql
SET search_path = public
AS $$
  WITH dead AS (
    SELECT company_id FROM scrape_logs
    WHERE scraped_at > now() - interval '7 days'
    GROUP BY company_id
    HAVING count(*) >= 12 AND bool_and(status = 'failed' AND error_message ~ '\m404\M')
  ), gone AS (
    UPDATE companies c SET is_active = false FROM dead d WHERE c.id = d.company_id AND c.is_active RETURNING 1
  )
  SELECT count(*)::int FROM gone;
$$;
CREATE INDEX IF NOT EXISTS idx_scrape_logs_scraped_at ON scrape_logs (scraped_at);

-- Called by the server only.
REVOKE EXECUTE ON FUNCTION job_similarities(vector), jobs_to_embed(int), prune_closed_jobs(boolean), retire_dead_boards() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION job_similarities(vector), jobs_to_embed(int), prune_closed_jobs(boolean), retire_dead_boards() TO service_role;

-- Cutover: from here on, only once the code that reads job_vectors is live.

-- Vectors the old code wrote in the meantime.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'jobs' AND column_name = 'embedding_v2') THEN
    EXECUTE 'INSERT INTO job_vectors (job_id, embedding)
             SELECT id, embedding_v2::halfvec(768) FROM jobs WHERE is_active AND embedding_v2 IS NOT NULL
             ON CONFLICT (job_id) DO NOTHING';
  END IF;
END $$;

DROP FUNCTION IF EXISTS match_jobs(vector, int);
DROP FUNCTION IF EXISTS match_jobs_v2(vector, int, text);
DROP FUNCTION IF EXISTS job_similarity(vector, uuid[]);
DROP FUNCTION IF EXISTS job_similarity_v2(vector, uuid[]);
DROP FUNCTION IF EXISTS match_jobs_for_user(vector, double precision, int);

ALTER TABLE jobs DROP COLUMN IF EXISTS embedding, DROP COLUMN IF EXISTS embedding_v2;
ALTER TABLE user_profiles DROP COLUMN IF EXISTS resume_embedding;

-- Never or barely read (pg_stat_user_indexes, 2026-12-02), and each one is written on every scan:
-- idx_match_user is a prefix of idx_match_user_status; section and work_type were scanned twice and once.
DROP INDEX IF EXISTS idx_match_user;
DROP INDEX IF EXISTS idx_match_section;
DROP INDEX IF EXISTS idx_jobs_work_type;

-- Then, on its own (it cannot run inside a transaction): VACUUM FULL jobs;
