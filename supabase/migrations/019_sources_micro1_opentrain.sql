-- 019: micro1's public job board (sitemap + JobPosting JSON-LD) and OpenTrain AI job-alert emails.

ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_ats_provider_check;
ALTER TABLE companies ADD CONSTRAINT companies_ats_provider_check CHECK (ats_provider IN (
  'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'breezy', 'teamtailor',
  'workday', 'amazon', 'eightfold', 'rippling', 'bamboohr', 'micro1',
  'hackernews', 'remotive', 'remoteok', 'arbeitnow', 'himalayas', 'jobicy', 'fourdayweek', 'themuse', 'adzuna', 'jooble',
  'weworkremotely', 'workingnomads', 'hasjob',
  'indeed_email', 'jsearch', 'googlejobs', 'linkedin_email', 'wttj_email', 'opentrain_email',
  'custom'
));
