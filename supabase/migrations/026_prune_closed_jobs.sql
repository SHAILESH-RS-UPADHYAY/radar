-- Closed jobs give their space back (2026-12-13).
--
-- On 2026-12-13 the database was 517 MB against the free plan's 500 MB: 33,276 of its 74,241 jobs were closed, and
-- with their descriptions and their 49,179 match rows they were most of that. prune_closed_jobs(boolean) from 021
-- deleted rows in one statement and only with RADAR_PRUNE_CLOSED=on, which was never set.

-- 1. A job's vector goes the moment the job closes, whichever path closes it (a source stops listing it, its page
--    says closed, a month unseen). job_similarities then reads only open jobs' vectors and needs no join to jobs.
--    A job that reopens is embedded again by the backfill: 3 to 80 jobs a day reopened in December.
CREATE OR REPLACE FUNCTION drop_vector_of_closed_job()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  DELETE FROM job_vectors WHERE job_id = NEW.id;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS jobs_closed_drop_vector ON jobs;
CREATE TRIGGER jobs_closed_drop_vector
  AFTER UPDATE OF is_active ON jobs
  FOR EACH ROW
  WHEN (OLD.is_active AND NOT NEW.is_active)
  EXECUTE FUNCTION drop_vector_of_closed_job();

-- The vectors of jobs closed before the trigger existed: 1,226 on 2026-12-13.
DELETE FROM job_vectors v USING jobs j WHERE j.id = v.job_id AND NOT j.is_active;

-- 2. Closed jobs leave a few hundred at a time, so each call ends well inside the 8 s statement limit that PostgREST
--    calls run under. A closed job is deleted, with its matches, when all of these hold:
--   · no source has listed it for 7 days (scraped_at);
--   · RADAR never found its page closed, or found it more than 30 days ago (the tombstone of migration 023 keeps a
--     board's copy of that posting closed, so it stays a month);
--   · it is not one of "Your finds" (pages added with the extension);
--   · no ZERO-DAY entry, tailored resume or coach note points at it;
--   · every match on it is plain: new, or hidden by RADAR when the job closed (retired from new), and carrying nothing
--     else. A save (RADAR's auto-saves too), an application, a person's own dismissal, an OPS stage, sent answers,
--     a note, a resume version, an OPS event or a retirement from the Vault is history, and so is any status this
--     file does not know.
-- The 993 plain matches on closed jobs kept for someone's history stay: 0.4 MB is not worth a second rule.
--
-- mode 'dry' deletes nothing and counts what 'on' would delete; 'on' deletes. The caller pages with after_scraped and
-- after_id, the last job of the batch before.
DROP FUNCTION IF EXISTS prune_closed_jobs(boolean);

CREATE OR REPLACE FUNCTION prune_closed_jobs(
  mode text DEFAULT 'dry',
  batch int DEFAULT 300,
  after_scraped timestamptz DEFAULT NULL,
  after_id uuid DEFAULT NULL,
  OUT examined int,
  OUT jobs int,
  OUT matches int,
  OUT last_scraped timestamptz,
  OUT last_id uuid
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  picked uuid[];
  doomed uuid[];
BEGIN
  IF mode IS NULL OR mode NOT IN ('dry', 'on') THEN
    RAISE EXCEPTION 'prune_closed_jobs: mode is dry or on, not %', coalesce(mode, 'null');
  END IF;

  -- The batch: closed jobs no source has listed for a week, oldest first, after the last one of the batch before.
  SELECT coalesce(array_agg(b.id ORDER BY b.scraped_at, b.id), '{}'),
         (array_agg(b.scraped_at ORDER BY b.scraped_at DESC, b.id DESC))[1],
         (array_agg(b.id ORDER BY b.scraped_at DESC, b.id DESC))[1]
    INTO picked, last_scraped, last_id
    FROM (
      SELECT j.id, j.scraped_at
        FROM jobs j
       WHERE NOT j.is_active
         AND j.scraped_at < now() - interval '7 days'
         AND (j.scraped_at, j.id) > (coalesce(after_scraped, '-infinity'),
                                     coalesce(after_id, '00000000-0000-0000-0000-000000000000'))
       ORDER BY j.scraped_at, j.id
       LIMIT least(greatest(coalesce(batch, 300), 1), 1000)
    ) b;
  examined := cardinality(picked);

  SELECT coalesce(array_agg(j.id), '{}')
    INTO doomed
    FROM jobs j
   WHERE j.id = ANY (picked)
     AND (j.closed_at IS NULL OR j.closed_at < now() - interval '30 days')
     AND j.company_id NOT IN (SELECT c.id FROM companies c WHERE c.name = 'Your finds')
     AND NOT EXISTS (SELECT 1 FROM apply_queue q WHERE q.job_id = j.id)
     AND NOT EXISTS (SELECT 1 FROM tailored_resumes t WHERE t.job_id = j.id)
     AND NOT EXISTS (SELECT 1 FROM coach_notes n WHERE n.job_id = j.id)
     AND NOT EXISTS (
       SELECT 1
         FROM match_scores m
        WHERE m.job_id = j.id
          AND NOT (
                (m.status = 'new'
                 OR (m.status = 'dismissed' AND m.retired_at IS NOT NULL AND coalesce(m.retired_from, 'new') = 'new'))
            AND NOT m.auto_saved
            AND m.stage IS NULL
            AND m.applied_at IS NULL
            AND m.notes IS NULL
            AND m.sent_answers IS NULL
            AND m.resume_version_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM ops_events e WHERE e.match_id = m.id)
          )
     );
  jobs := cardinality(doomed);
  SELECT count(*) INTO matches FROM match_scores m WHERE m.job_id = ANY (doomed);

  IF mode = 'on' THEN
    -- ponytail: a save made in the milliseconds between the check above and this delete would go with the job. These
    -- jobs closed a week ago and no list shows them; repeat the check inside the delete if that ever happens.
    DELETE FROM jobs j WHERE j.id = ANY (doomed) AND NOT j.is_active;
    GET DIAGNOSTICS jobs = ROW_COUNT;
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION prune_closed_jobs(text, int, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION prune_closed_jobs(text, int, timestamptz, uuid) TO service_role;

-- 3. Each job and match a delete takes is looked up in the tables that hang off it (ON DELETE CASCADE): without an
--    index that is a full read of the table per row, 28,275 jobs and 37,815 matches on the first pass, and the ZERO-DAY
--    queue grows every day.
CREATE INDEX IF NOT EXISTS idx_ops_events_match ON ops_events (match_id);
CREATE INDEX IF NOT EXISTS idx_apply_queue_match ON apply_queue (match_id);
CREATE INDEX IF NOT EXISTS idx_apply_queue_job ON apply_queue (job_id);
CREATE INDEX IF NOT EXISTS idx_tailored_resumes_job ON tailored_resumes (job_id);
CREATE INDEX IF NOT EXISTS idx_coach_notes_job ON coach_notes (job_id);
