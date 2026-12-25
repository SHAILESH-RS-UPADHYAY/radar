-- 053: where each application came from. `source` is the first of the three that knew of it: 'radar' (sent or marked in
-- RADAR), 'gmail' (read from your inbox) or 'manual' (added by hand). `other_sources` lists the ones that found the
-- same application later. Both are empty on a match that is not an application. The site it went through (LinkedIn,
-- Indeed...) is not stored: the link says it.
-- `source_backup` is what a row held in the two columns before this file filled them, and NULL on a row it left alone.
ALTER TABLE match_scores
  ADD COLUMN IF NOT EXISTS source text CHECK (source IN ('radar', 'gmail', 'manual')),
  ADD COLUMN IF NOT EXISTS other_sources text[] NOT NULL DEFAULT '{}'
    CHECK (other_sources <@ ARRAY['radar', 'gmail', 'manual']),
  ADD COLUMN IF NOT EXISTS source_backup jsonb;

-- The applications sent before this file, from the marks they carry. A row that has a source is never touched, so
-- running this again changes nothing.
WITH marks AS (
  SELECT m.id,
    -- RADAR's own marks: ZERO-DAY sent it, the form's answers were kept, a tailored resume went out, or the extension
    -- noted its page. "Add applied job" writes the same note with the job's own link: that one is yours.
    (m.sent_answers IS NOT NULL
      OR m.resume_version_id IS NOT NULL
      OR (m.notes LIKE 'Sent from http%' AND NOT (
            j.external_id LIKE 'page:%'
            AND rtrim(split_part(substr(m.notes, 11), '#', 1), '/') = rtrim(j.apply_url, '/')))
      OR EXISTS (SELECT 1 FROM apply_queue q WHERE q.match_id = m.id AND q.status = 'submitted')
      OR EXISTS (SELECT 1 FROM ops_events e WHERE e.match_id = m.id AND e.kind = 'autopilot_applied')) AS by_radar,
    -- Opened by the Gmail sync: a job made from a mail, or a listed job whose application starts at a mail's own time.
    (j.external_id LIKE 'mail:%'
      OR EXISTS (SELECT 1 FROM ops_events e
                 WHERE e.match_id = m.id AND e.source = 'gmail' AND e.occurred_at = m.applied_at)) AS by_gmail,
    EXISTS (SELECT 1 FROM ops_events e WHERE e.match_id = m.id AND e.source = 'gmail') AS has_mail
  FROM match_scores m
  JOIN jobs j ON j.id = m.job_id
  WHERE m.status = 'applied' AND m.source IS NULL
)
UPDATE match_scores m
SET source_backup = jsonb_build_object('source', m.source, 'other_sources', m.other_sources),
    source = CASE WHEN k.by_radar THEN 'radar' WHEN k.by_gmail THEN 'gmail' ELSE 'manual' END,
    other_sources = CASE WHEN (k.by_radar AND k.by_gmail) OR (k.has_mail AND NOT k.by_gmail)
                         THEN ARRAY['gmail'] ELSE '{}'::text[] END
FROM marks k
WHERE k.id = m.id;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; every application stays, only where it came from is forgotten):
-- ALTER TABLE match_scores
--   DROP COLUMN IF EXISTS source_backup,
--   DROP COLUMN IF EXISTS other_sources,
--   DROP COLUMN IF EXISTS source;
-- NOTIFY pgrst, 'reload schema';
