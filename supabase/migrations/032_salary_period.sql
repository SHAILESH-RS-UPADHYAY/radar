-- What a job's pay figure was per (2026-12-21): 'month' figures are stored ×12 already, 'hour' ones as they are, and
-- readers never convert a row whose period is known. Rows stored before this stay NULL (the old small-figure guess).
-- Add-only: one new nullable column with no default value to fill, no existing row or column is changed.
--
-- Rollback (the app reads a missing period as unknown):
--   ALTER TABLE jobs DROP COLUMN IF EXISTS salary_period;

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS salary_period text
  CHECK (salary_period IN ('year', 'month', 'hour'));
