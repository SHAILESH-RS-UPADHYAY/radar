-- 051: open questions (batch 14, phase 6). One row per form question RADAR left to you and the job whose form asked
-- it. Preferences lists the questions asked most; one answer there fills every later form that asks. Only questions
-- one answer fits everywhere are kept: never a consent or declaration, pay, a cover letter or "why this company".
-- Until this runs nothing is kept and Preferences shows no such panel.
CREATE TABLE IF NOT EXISTS open_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  question text NOT NULL,
  question_norm text NOT NULL,
  field_type text NOT NULL,
  -- The choices of a list, so Preferences can offer the same ones. NULL for a box that takes words.
  options jsonb,
  options_hash text NOT NULL DEFAULT '',
  required boolean NOT NULL DEFAULT false,
  -- A job that is pruned later leaves its row: the form still asked, and `company` still says who.
  job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
  company text,
  asked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, question_norm, options_hash, job_id)
);
-- For the jobs that are pruned: without it every deleted job reads this whole table to clear its job_id.
CREATE INDEX IF NOT EXISTS open_questions_job_idx ON open_questions (job_id);
ALTER TABLE open_questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS open_questions_own_read ON open_questions;
CREATE POLICY open_questions_own_read ON open_questions FOR SELECT TO authenticated
  USING (user_id = (SELECT radar_uid()));

-- One line per question of ONE account, the ones asked on most forms first, each in its latest wording.
CREATE OR REPLACE FUNCTION open_question_list(uid text)
RETURNS TABLE (
  question_norm text, options_hash text, question text, field_type text, options jsonb, required boolean,
  asked bigint, companies text[], last_asked_at timestamptz
)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT q.question_norm, q.options_hash,
         (array_agg(q.question ORDER BY q.asked_at DESC))[1],
         (array_agg(q.field_type ORDER BY q.asked_at DESC))[1],
         (array_agg(q.options ORDER BY q.asked_at DESC))[1],
         bool_or(q.required),
         count(*),
         array_agg(DISTINCT q.company) FILTER (WHERE q.company IS NOT NULL),
         max(q.asked_at)
  FROM open_questions q
  WHERE q.user_id = uid
  GROUP BY q.question_norm, q.options_hash
  ORDER BY count(*) DESC, max(q.asked_at) DESC, q.question_norm, q.options_hash;
$$;
REVOKE ALL ON FUNCTION open_question_list(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION open_question_list(text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; the list goes, every answer you taught RADAR stays):
-- DROP FUNCTION IF EXISTS open_question_list(text);
-- DROP TABLE IF EXISTS open_questions;
-- NOTIFY pgrst, 'reload schema';
