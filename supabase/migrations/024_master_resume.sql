-- The master resume OVERCLOCK tailors from: the user's resume as structured data, word for word
-- (src/lib/resume/master.ts). Read from the resume text on first use, or from a LaTeX resume with
-- scripts/master-from-tex.mjs. A stored master is used only while it still matches the resume text.
alter table public.user_profiles add column if not exists master_resume jsonb;
