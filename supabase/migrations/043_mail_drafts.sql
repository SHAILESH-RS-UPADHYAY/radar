-- 043: Gmail drafts and calendar holds (batch 08, phase 11; flag mail_drafts). Which scopes each inbox's grant holds,
-- so RADAR writes a draft or a tentative event only for an inbox you connected with CONNECT DRAFTS.
ALTER TABLE gmail_links ADD COLUMN IF NOT EXISTS scopes text[];
NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; drafts and events already made stay in Gmail and Calendar):
-- ALTER TABLE gmail_links DROP COLUMN IF EXISTS scopes;
-- NOTIFY pgrst, 'reload schema';
