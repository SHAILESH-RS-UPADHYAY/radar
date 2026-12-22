-- Run by scripts/test-migrations.sh on the throwaway Postgres. Everything is rolled back.
BEGIN;
INSERT INTO user_profiles (id) VALUES ('ua');
DO $$
DECLARE
  bad text;
BEGIN
  ASSERT (SELECT recon_look IS NULL FROM user_profiles WHERE id = 'ua'), 'an account starts without a choice';
  UPDATE user_profiles SET recon_look = 'dossier' WHERE id = 'ua';
  UPDATE user_profiles SET recon_look = 'night' WHERE id = 'ua';
  UPDATE user_profiles SET recon_look = NULL WHERE id = 'ua';
  FOREACH bad IN ARRAY ARRAY['', 'Night', 'paper'] LOOP
    BEGIN
      UPDATE user_profiles SET recon_look = bad WHERE id = 'ua';
      RAISE EXCEPTION 'accepted: %', bad;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
END $$;
ROLLBACK;
