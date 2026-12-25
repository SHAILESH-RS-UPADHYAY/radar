-- 053: every application saved before it gets the source its marks say, nothing else changes, and only the three
-- known sources are taken.
DO $$
DECLARE got text;
BEGIN
  SELECT string_agg(j.title || '=' || coalesce(m.source, '-') || array_to_string(m.other_sources, '+', '') ||
                    CASE WHEN m.source_backup IS NULL THEN '!' ELSE '' END, ', ' ORDER BY j.title)
  INTO got FROM match_scores m JOIN jobs j ON j.id = m.job_id WHERE m.user_id = 'src';
  ASSERT got = 'added by hand=manualgmail, adopted=radar, answers=radar, mail=gmail, mail twin=gmail, no mark=manual, '
    || 'queue=radar, resume=radar, saved=-!, sent and mailed=radargmail, sent at the mail''s time=radargmail, '
    || 'success page=radar', got;
  ASSERT (SELECT bool_and(applied_at = '2026-12-01T10:00:00Z' AND stage = 'applied') FROM match_scores WHERE user_id = 'src'),
    'an application itself was changed';
  ASSERT (SELECT source_backup FROM match_scores WHERE user_id = 'src' AND source = 'gmail' LIMIT 1)
    = '{"source": null, "other_sources": []}', 'the backup holds what was there before';
  BEGIN
    UPDATE match_scores SET source = 'pigeon' WHERE user_id = 'src';
    RAISE EXCEPTION 'an unknown source was taken';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE match_scores SET other_sources = '{gmail,pigeon}' WHERE user_id = 'src';
    RAISE EXCEPTION 'an unknown other source was taken';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
DELETE FROM user_profiles WHERE id = 'src';
DELETE FROM companies WHERE id = '00000000-0000-4000-8000-0000000053c0';
