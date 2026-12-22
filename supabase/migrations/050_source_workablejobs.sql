-- 050: a new source name, workablejobs: Jobs by Workable (jobs.workable.com), the public board of every employer that
-- hires through Workable. RADAR reads it by country (RADAR_WORKABLE_LOCATIONS: India and the UAE unless set).
-- Until this runs, the board's row cannot be added: each run logs "[SEED] Jobs by Workable waits for its migration"
-- and reads every other source as before. No row is rewritten.

ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_ats_provider_check;
ALTER TABLE companies ADD CONSTRAINT companies_ats_provider_check CHECK (ats_provider IN (
  'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'breezy', 'teamtailor',
  'workday', 'amazon', 'eightfold', 'rippling', 'bamboohr', 'micro1',
  'keka', 'darwinbox', 'zohorecruit', 'freshteam',
  'hackernews', 'remotive', 'remoteok', 'arbeitnow', 'himalayas', 'jobicy', 'fourdayweek', 'themuse', 'adzuna', 'jooble',
  'weworkremotely', 'workingnomads', 'hasjob', 'workablejobs',
  'indeed_email', 'jsearch', 'googlejobs', 'linkedin_email', 'wttj_email', 'opentrain_email', 'iimjobs_email', 'shine_email',
  'naukri_email', 'wellfound_email', 'instahyre_email', 'trueup_email', 'startupmap_email',
  'custom'
));

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; the board's row is parked, never deleted, so no job or application is lost):
-- UPDATE companies SET ats_provider = 'custom', is_active = false WHERE ats_provider = 'workablejobs';
-- ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_ats_provider_check;
-- ALTER TABLE companies ADD CONSTRAINT companies_ats_provider_check CHECK (ats_provider IN (
--   'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'breezy', 'teamtailor',
--   'workday', 'amazon', 'eightfold', 'rippling', 'bamboohr', 'micro1',
--   'keka', 'darwinbox', 'zohorecruit', 'freshteam',
--   'hackernews', 'remotive', 'remoteok', 'arbeitnow', 'himalayas', 'jobicy', 'fourdayweek', 'themuse', 'adzuna', 'jooble',
--   'weworkremotely', 'workingnomads', 'hasjob',
--   'indeed_email', 'jsearch', 'googlejobs', 'linkedin_email', 'wttj_email', 'opentrain_email', 'iimjobs_email', 'shine_email',
--   'naukri_email', 'wellfound_email', 'instahyre_email', 'trueup_email', 'startupmap_email',
--   'custom'
-- ));
-- NOTIFY pgrst, 'reload schema';
