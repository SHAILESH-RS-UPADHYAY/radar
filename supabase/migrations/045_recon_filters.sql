-- 045: Recon's missing filters (batch 10, phase 2; internal name scout). Each saved search gets the most years a job may
-- ask for, remote, a visa or relocation for jobs abroad, a yearly pay floor in its currency, and AI companies only.
-- Searches saved before this get 2 years; the other filters start off. Constant defaults, so no row is rewritten.
ALTER TABLE saved_searches
  ADD COLUMN IF NOT EXISTS max_years smallint DEFAULT 2 CHECK (max_years BETWEEN 0 AND 20), -- NULL: any
  ADD COLUMN IF NOT EXISTS remote text NOT NULL DEFAULT 'any' CHECK (remote IN ('any', 'remote', 'anywhere')),
  ADD COLUMN IF NOT EXISTS visa boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pay_floor int CHECK (pay_floor > 0),
  ADD COLUMN IF NOT EXISTS pay_currency text CHECK (pay_currency ~ '^[A-Z]{3}$'),
  ADD COLUMN IF NOT EXISTS ai_only boolean NOT NULL DEFAULT false;

-- A floor means nothing without its currency.
ALTER TABLE saved_searches DROP CONSTRAINT IF EXISTS saved_searches_pay_pair;
ALTER TABLE saved_searches
  ADD CONSTRAINT saved_searches_pay_pair CHECK ((pay_floor IS NULL) = (pay_currency IS NULL));

-- Until batch 10 every run failed to read the matches and moved this marker on, so no search ever found a job. Empty, the
-- next run looks through the last 7 days again, with the filters above.
UPDATE saved_searches SET last_run_at = NULL WHERE last_run_at IS NOT NULL;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; the searches stay, their new filters are lost and Recon goes back to 2 years for all):
-- ALTER TABLE saved_searches
--   DROP COLUMN IF EXISTS max_years,
--   DROP COLUMN IF EXISTS remote,
--   DROP COLUMN IF EXISTS visa,
--   DROP COLUMN IF EXISTS pay_floor,
--   DROP COLUMN IF EXISTS pay_currency,
--   DROP COLUMN IF EXISTS ai_only;
-- NOTIFY pgrst, 'reload schema';
