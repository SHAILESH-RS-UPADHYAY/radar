-- Applications as the app saved them before 053, one per way of telling where it came from.
-- supabase/tests/053_application_source.sql checks what became of them and takes them out.
INSERT INTO user_profiles (id) VALUES ('src');
INSERT INTO companies (id, name, ats_provider, careers_url, category) VALUES
  ('00000000-0000-4000-8000-0000000053c0', 'Alder Test', 'custom', 'https://alder.test', 'Startup');
INSERT INTO jobs (id, company_id, external_id, title, apply_url)
SELECT ('00000000-0000-4000-8000-0000000531' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-0000000053c0', ext, name,
       'https://alder.test/jobs/' || n
FROM (VALUES
  (1, 'a1', 'answers'), (2, 'a2', 'queue'), (3, 'a3', 'success page'), (4, 'page:4', 'added by hand'),
  (5, 'mail:5', 'mail'), (6, 'a6', 'mail twin'), (7, 'a7', 'no mark'), (8, 'a8', 'resume'), (9, 'a9', 'saved'),
  (10, 'a10', 'sent and mailed'), (11, 'a11', 'sent at the mail''s time'), (12, 'page:12', 'adopted')
) t(n, ext, name);
INSERT INTO match_scores (user_id, job_id, score, section, status, stage, applied_at, notes, sent_answers)
SELECT 'src', id, 1, 'recommended', CASE title WHEN 'saved' THEN 'saved' ELSE 'applied' END, 'applied',
  '2026-12-01T10:00:00Z',
  CASE title WHEN 'success page' THEN 'Sent from https://alder.test/thanks'
             WHEN 'adopted' THEN 'Sent from https://alder.test/thanks'
             WHEN 'added by hand' THEN 'Sent from https://alder.test/jobs/4/#top' END,
  CASE WHEN title IN ('answers', 'sent and mailed', 'sent at the mail''s time') THEN '[{"q":"Name","a":"Asha"}]'::jsonb END
FROM jobs WHERE company_id = '00000000-0000-4000-8000-0000000053c0';
INSERT INTO apply_queue (user_id, match_id, job_id, run_date, rank, status)
SELECT 'src', m.id, m.job_id, '2026-12-01', 1, 'submitted' FROM match_scores m JOIN jobs j ON j.id = m.job_id
WHERE m.user_id = 'src' AND j.title = 'queue';
INSERT INTO tailored_resumes (user_id, job_id, content, model)
SELECT 'src', id, '{}', 'x' FROM jobs WHERE title = 'resume' AND company_id = '00000000-0000-4000-8000-0000000053c0';
UPDATE match_scores SET resume_version_id = (SELECT id FROM tailored_resumes WHERE user_id = 'src')
WHERE user_id = 'src' AND job_id = (SELECT job_id FROM tailored_resumes WHERE user_id = 'src');
INSERT INTO ops_events (user_id, match_id, source, kind, summary, external_id, occurred_at)
SELECT 'src', m.id, 'gmail', 'received', 'Thanks', 'g-' || m.id,
  CASE j.title WHEN 'sent and mailed' THEN '2026-12-01T10:03:00Z'::timestamptz
               WHEN 'added by hand' THEN '2026-12-01T10:05:00Z' ELSE '2026-12-01T10:00:00Z' END
FROM match_scores m JOIN jobs j ON j.id = m.job_id
WHERE m.user_id = 'src' AND j.title IN ('mail', 'mail twin', 'sent and mailed', 'sent at the mail''s time', 'added by hand');
