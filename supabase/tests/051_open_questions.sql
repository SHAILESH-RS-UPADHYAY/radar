-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua'), ('ub');
INSERT INTO companies (id, name, careers_url, ats_provider, category) VALUES
  ('00000000-0000-0000-0000-0000000000c1', 'Acme', 'https://acme.example/careers', 'greenhouse', 'Startup');
INSERT INTO jobs (id, company_id, external_id, title, apply_url) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', 'j1', 'AI Engineer', 'https://acme.example/1'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000c1', 'j2', 'ML Engineer', 'https://acme.example/2'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000c1', 'j3', 'Data Engineer', 'https://acme.example/3');
INSERT INTO open_questions (user_id, question, question_norm, field_type, options, options_hash, required, job_id, company, asked_at) VALUES
  ('ua', 'Which city do you live in?', 'which city do you live in', 'text', NULL, '', false, '00000000-0000-0000-0000-0000000000a1', 'Acme', now() - interval '3 days'),
  ('ua', 'Which city do you live in? *', 'which city do you live in', 'text', NULL, '', true, '00000000-0000-0000-0000-0000000000a2', 'Borealis', now() - interval '1 day'),
  ('ua', 'Which city do you live in?', 'which city do you live in', 'text', NULL, '', false, '00000000-0000-0000-0000-0000000000a3', 'Acme', now() - interval '2 days'),
  ('ua', 'Do you have a driving licence?', 'do you have a driving licence', 'select', '["Yes","No"]', 'yn', false, '00000000-0000-0000-0000-0000000000a1', 'Acme', now()),
  ('ub', 'Which city do you live in?', 'which city do you live in', 'text', NULL, '', false, '00000000-0000-0000-0000-0000000000a1', 'Acme', now());

DO $$
DECLARE r record;
BEGIN
  -- The same question from the same job again is the same row: the server writes it with ON CONFLICT DO NOTHING.
  INSERT INTO open_questions (user_id, question, question_norm, field_type, options_hash, job_id, company)
    VALUES ('ua', 'Which city do you live in?', 'which city do you live in', 'text', '', '00000000-0000-0000-0000-0000000000a1', 'Acme')
    ON CONFLICT (user_id, question_norm, options_hash, job_id) DO NOTHING;
  ASSERT (SELECT count(*) FROM open_questions WHERE user_id = 'ua') = 4, 'a job counts once for a question';

  ASSERT (SELECT count(*) FROM open_question_list('ua')) = 2, 'one line per question, never another account';
  SELECT * INTO r FROM open_question_list('ua') LIMIT 1;
  ASSERT r.question_norm = 'which city do you live in' AND r.asked = 3, 'the question asked most comes first';
  ASSERT r.question = 'Which city do you live in? *', 'in its latest wording';
  ASSERT r.required AND r.companies = ARRAY['Acme', 'Borealis'], 'required once is required; each company once';
  SELECT * INTO r FROM open_question_list('ua') OFFSET 1 LIMIT 1;
  ASSERT r.options = '["Yes","No"]'::jsonb AND r.field_type = 'select', 'a list keeps its choices';

  -- A pruned job leaves the row, with the company still on it.
  DELETE FROM jobs WHERE id = '00000000-0000-0000-0000-0000000000a3';
  ASSERT (SELECT asked FROM open_question_list('ua') LIMIT 1) = 3, 'the form still asked';
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"ua"}', true);
DO $$
BEGIN
  ASSERT (SELECT count(*) = 4 FROM open_questions), 'ua reads only its own questions';
END $$;
ROLLBACK;
