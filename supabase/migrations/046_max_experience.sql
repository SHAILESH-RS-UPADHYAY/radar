-- 046: Preferences > Max experience required (batch 10, phase 3). Discovery, GHOST MODE and Recon's inbox hide jobs that
-- ask for more years than this. NULL: the account never chose, so the app's default holds (2 on the owner's account, any
-- on every other). 99: any. No row is rewritten.
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS max_exp_years smallint CHECK (max_exp_years BETWEEN 0 AND 99);

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; every account goes back to the default above):
-- ALTER TABLE user_profiles DROP COLUMN IF EXISTS max_exp_years;
-- NOTIFY pgrst, 'reload schema';
