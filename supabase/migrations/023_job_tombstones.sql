-- RADAR: a posting RADAR opened and found closed stays closed.
--
-- Boards and some feeds keep listing a posting for days after the employer closed it, and every scrape wrote
-- is_active = true back onto it. A job you reported dead was open again after the next scrape, and its match came back
-- with it (December 2026). closed_at marks a posting whose own page said it was closed. The scraper keeps such a job
-- closed until its text changes (a re-post) or a link check finds the page open again (src/lib/pipeline/scrape.ts,
-- recordChecks in src/lib/pipeline/verify.ts).
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS closed_at timestamptz;
