-- 047: Preferences > Recon look (batch 11, phase 2): how /recon looks for this account, 'night' (Night Ops) or 'dossier'
-- (Classified Dossier). NULL: the account never chose, so Night Ops. Until this runs the choice stays in the browser it
-- was made in. No row is rewritten.
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS recon_look text CHECK (recon_look IN ('night', 'dossier'));

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; every account goes back to Night Ops, or to the look kept in its browser):
-- ALTER TABLE user_profiles DROP COLUMN IF EXISTS recon_look;
-- NOTIFY pgrst, 'reload schema';
