-- 028: Discovery reads one user's new matches best first, a page at a time (2026-12-13).
--
-- The only index in score order was idx_match_score, across every user. Reading one user's best 1,000 new matches
-- walked 12,050 rows of all eleven users and took 6.6 s of the 8 s statement limit on 2026-12-13. Discovery now
-- pages through every match (keyset on score, then id), so each page has to start where the last one stopped.
-- This index leads with the same two columns as idx_match_user_status, so it serves that index's reads too and
-- replaces it.
--
-- CONCURRENTLY keeps match_scores writable while the index builds (a plain build blocks the cron's writes, and on a
-- slow day those give up after 8 s). It cannot run inside a transaction: send each statement on its own.
-- A failed or cancelled build leaves an INVALID index that IF NOT EXISTS then skips. Drop the old index only after
--   SELECT indisvalid FROM pg_index WHERE indexrelid = 'idx_match_user_status_score'::regclass;
-- returns true. If false: DROP INDEX CONCURRENTLY idx_match_user_status_score; and build it again.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_match_user_status_score
  ON match_scores (user_id, status, score DESC, id DESC);

DROP INDEX CONCURRENTLY IF EXISTS idx_match_user_status;
