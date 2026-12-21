-- 041: the answer bank (batch 08, phase 9; flag answer_memory). One row per question an account answered, with the
-- question's vector, so a differently worded question on a later form finds it. Matching also needs the same kind
-- of field and the same choices (options_hash), so a Yes/No never goes into a text box or the other way round.
CREATE TABLE IF NOT EXISTS answer_bank (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  question text NOT NULL,
  question_norm text NOT NULL,
  embedding vector(768),
  field_type text NOT NULL,
  options_hash text NOT NULL DEFAULT '',
  answer text NOT NULL,
  site text,
  job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
  times_used int NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  source text NOT NULL DEFAULT 'needs_you' CHECK (source IN ('needs_you', 'learned', 'import')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, question_norm, field_type, options_hash)
);
CREATE INDEX IF NOT EXISTS idx_answer_bank_user ON answer_bank (user_id, field_type, options_hash);
ALTER TABLE answer_bank ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS answer_bank_own_read ON answer_bank;
CREATE POLICY answer_bank_own_read ON answer_bank FOR SELECT TO authenticated USING (user_id = radar_uid());

-- The closest answers of ONE account for this kind of field and these choices. No index on the vector: an account
-- has hundreds of answers at most, and the filter on (user_id, field_type, options_hash) leaves a handful.
CREATE OR REPLACE FUNCTION recall_answers(uid text, q vector(768), ftype text, ohash text, k int DEFAULT 3)
RETURNS TABLE (id uuid, question text, answer text, similarity float8)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT b.id, b.question, b.answer, 1 - (b.embedding <=> q)
  FROM answer_bank b
  WHERE b.user_id = uid AND b.field_type = ftype AND b.options_hash = ohash AND b.embedding IS NOT NULL
  ORDER BY b.embedding <=> q
  LIMIT k;
$$;
REVOKE ALL ON FUNCTION recall_answers(text, vector, text, text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION recall_answers(text, vector, text, text, int) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; deletes the bank, the Application Kit's learned answers stay):
-- DROP FUNCTION IF EXISTS recall_answers(text, vector, text, text, int);
-- DROP TABLE IF EXISTS answer_bank;
-- NOTIFY pgrst, 'reload schema';
