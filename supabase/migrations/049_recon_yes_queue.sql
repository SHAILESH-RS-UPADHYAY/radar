-- 049: Recon's Yes answers at once (batch 12, phase 6). The Recon worker (scripts/scout.ts) tailors the resume and writes
-- the letter, and these columns say how far it is:
--   tailor_state  queued, running, ready or failed. NULL: no Yes yet, or a Yes from before this file.
--   tailor_at     queued: not before this time. running: free to take again after this time. ready, failed: when.
--   tailor_tries  how often the worker has started it.
--   tailor_error  why the last try failed, in words for the card.
-- Until this runs a Yes waits for the tailoring, as before. No row is rewritten.
ALTER TABLE scout_items
  ADD COLUMN IF NOT EXISTS tailor_state text CHECK (tailor_state IN ('queued', 'running', 'ready', 'failed')),
  ADD COLUMN IF NOT EXISTS tailor_at timestamptz,
  ADD COLUMN IF NOT EXISTS tailor_tries int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tailor_error text;
-- What the worker asks for every two seconds.
CREATE INDEX IF NOT EXISTS idx_scout_items_tailor ON scout_items (tailor_at)
  WHERE tailor_state IN ('queued', 'running');

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; a Yes that is still waiting keeps its place in the Vault and is not tailored):
-- DROP INDEX IF EXISTS idx_scout_items_tailor;
-- ALTER TABLE scout_items DROP COLUMN IF EXISTS tailor_state, DROP COLUMN IF EXISTS tailor_at,
--   DROP COLUMN IF EXISTS tailor_tries, DROP COLUMN IF EXISTS tailor_error;
-- NOTIFY pgrst, 'reload schema';
