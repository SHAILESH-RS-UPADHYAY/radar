-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
INSERT INTO answer_bank (user_id, question, question_norm, embedding, field_type, options_hash, answer) VALUES
  ('ua', 'Notice period?', 'notice period', array_fill(0.1, ARRAY[768])::vector, 'text', '', '30 days'),
  ('ub', 'Notice period?', 'notice period', array_fill(0.1, ARRAY[768])::vector, 'text', '', 'B answer'),
  ('ua', 'Relocate?', 'relocate', array_fill(0.1, ARRAY[768])::vector, 'select', 'yn', 'Yes');
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM recall_answers('ua', array_fill(0.1, ARRAY[768])::vector, 'text', '');
  ASSERT r.answer = '30 days' AND r.similarity > 0.99, 'the closest answer of this account';
  ASSERT (SELECT count(*) = 1 FROM recall_answers('ua', array_fill(0.1, ARRAY[768])::vector, 'text', '')),
    'never another account, never another kind of field';
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$
BEGIN
  ASSERT (SELECT count(*) = 2 FROM answer_bank), 'ua reads only its own answers';
END $$;
ROLLBACK;
