-- Discovery's posting age window becomes a per-user setting (owner, 2026-12-20): 7, 14, 30, 60 or 120 days.
-- Add-only: one new column with a default, no existing row or column is changed.
--
-- Rollback (drops only this setting; Discovery falls back to 14 days in code):
--   ALTER TABLE user_profiles DROP COLUMN IF EXISTS posting_max_age_days;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS posting_max_age_days smallint NOT NULL DEFAULT 14
  CHECK (posting_max_age_days IN (7, 14, 30, 60, 120));
