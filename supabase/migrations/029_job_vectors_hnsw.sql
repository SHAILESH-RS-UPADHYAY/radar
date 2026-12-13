-- 029: an HNSW index on job vectors. Written down, NOT applied (owner's decision, 2026-12-13).
--
-- What it would and would not do:
-- · It speeds up "the k jobs closest to this resume" (ORDER BY embedding <=> q LIMIT k), and the answer is
--   approximate: some of the true closest jobs can be missing. A query through it returns at most hnsw.ef_search
--   rows (40 by default) unless iterative scans are on (pgvector 0.8), so a LIMIT of 500 could come back with 40.
-- · RADAR never asks that. Matching scores every open job for every user (027), with no limit, so it reads every
--   vector whatever the index. An HNSW index makes that scan no faster.
-- · It costs space and time: roughly the size of the vectors again (job_vectors was 28 MB for 14,452 vectors on
--   2026-12-13), and a slower insert for every newly embedded job.
-- Apply it if a feature ever needs the top k only (for example "jobs like this one"). Each statement on its own:
-- CONCURRENTLY cannot run inside a transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_job_vectors_hnsw
  ON job_vectors USING hnsw (embedding halfvec_cosine_ops);
