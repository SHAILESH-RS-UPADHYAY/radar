-- 027: the resume-to-every-job similarity scan reads job_vectors alone, a range of pages per call (2026-12-13).
--
-- job_similarities (021) joined jobs to skip the vectors of closed jobs. On 2026-12-13 one call took 6.2 s of the 8 s
-- statement limit cold, most of it reading jobs. Since 026 a job loses its vector when it closes, so the join has
-- nothing left to skip. Apply 026 first: before it, the scan also returns closed jobs' vectors (matching only looks up
-- open jobs, but its similarity spread would count them).
--
-- Every vector is still read, with no index and no limit: RADAR scores every open job for every user. The caller
-- reads from_page to to_page, then the next range, until `pages` (the table's size when the call ran) is reached.
-- 500 pages are about 2,150 vectors: 0.6 s on 2026-12-13 with a third of them read from disk.
-- A vector rewritten while a scan runs can move to a page the scan already passed, or to one ahead of it: that job
-- misses one scan or is read twice. Both are harmless, and the next scan reads it again.
--
-- Called with the vector alone (the code before this change), it reads the whole table in one call, as 021 did.
DROP FUNCTION IF EXISTS job_similarities(vector);

CREATE OR REPLACE FUNCTION job_similarities(
  query_embedding vector(768),
  from_page int DEFAULT 0,
  to_page int DEFAULT NULL
)
RETURNS TABLE (ids uuid[], sims real[], pages int)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce(array_agg(v.job_id), '{}'),
         coalesce(array_agg((1 - (v.embedding <=> query_embedding::halfvec(768)))::real), '{}'),
         (pg_relation_size('job_vectors') / current_setting('block_size')::int)::int
  FROM job_vectors v
  WHERE v.ctid >= format('(%s,0)', from_page)::tid
    AND v.ctid < format('(%s,0)', coalesce(to_page, 2147483647))::tid;
$$;

REVOKE EXECUTE ON FUNCTION job_similarities(vector, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION job_similarities(vector, int, int) TO service_role;
