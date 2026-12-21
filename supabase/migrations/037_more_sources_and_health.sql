-- 037: more sources (batch 08, phase 5) and a health summary per source for the admin page.
--   * New source names: the Indian ATS adapters (keka, darwinbox, zohorecruit, freshteam) and five alert mails
--     (naukri_email, wellfound_email, instahyre_email, trueup_email, startupmap_email). The app seeds and reads them
--     only with the more_sources flag on.
--   * source_health(since): boards, reads, failures, jobs found and the last error per source, read by
--     /api/admin/sources with the service role only.

ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_ats_provider_check;
ALTER TABLE companies ADD CONSTRAINT companies_ats_provider_check CHECK (ats_provider IN (
  'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'breezy', 'teamtailor',
  'workday', 'amazon', 'eightfold', 'rippling', 'bamboohr', 'micro1',
  'keka', 'darwinbox', 'zohorecruit', 'freshteam',
  'hackernews', 'remotive', 'remoteok', 'arbeitnow', 'himalayas', 'jobicy', 'fourdayweek', 'themuse', 'adzuna', 'jooble',
  'weworkremotely', 'workingnomads', 'hasjob',
  'indeed_email', 'jsearch', 'googlejobs', 'linkedin_email', 'wttj_email', 'opentrain_email', 'iimjobs_email', 'shine_email',
  'naukri_email', 'wellfound_email', 'instahyre_email', 'trueup_email', 'startupmap_email',
  'custom'
));

CREATE OR REPLACE FUNCTION source_health(since timestamptz DEFAULT now() - interval '7 days')
RETURNS TABLE (
  provider text, boards bigint, active bigint, reads bigint, failed bigint, jobs_found bigint,
  last_ok timestamptz, last_failed timestamptz, last_error text
)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH b AS (
    SELECT ats_provider AS provider, count(*) AS boards, count(*) FILTER (WHERE is_active) AS active
    FROM companies WHERE ats_provider IS NOT NULL GROUP BY ats_provider
  ), l AS (
    SELECT c.ats_provider AS provider, s.status, s.jobs_found, s.error_message, s.scraped_at
    FROM scrape_logs s JOIN companies c ON c.id = s.company_id
    WHERE s.scraped_at >= since
  )
  SELECT b.provider, b.boards, b.active,
    count(l.status), count(l.status) FILTER (WHERE l.status = 'failed'), coalesce(sum(l.jobs_found), 0)::bigint,
    max(l.scraped_at) FILTER (WHERE l.status <> 'failed'), max(l.scraped_at) FILTER (WHERE l.status = 'failed'),
    (array_agg(left(l.error_message, 300) ORDER BY l.scraped_at DESC) FILTER (WHERE l.status = 'failed'))[1]
  FROM b LEFT JOIN l ON l.provider = b.provider
  GROUP BY b.provider, b.boards, b.active
  ORDER BY b.provider;
$$;
REVOKE ALL ON FUNCTION source_health(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION source_health(timestamptz) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; rows on the new sources are parked, never deleted, so no job or application is lost):
-- UPDATE companies SET ats_provider = 'custom', is_active = false
--   WHERE ats_provider IN ('keka', 'darwinbox', 'zohorecruit', 'freshteam', 'naukri_email', 'wellfound_email',
--                          'instahyre_email', 'trueup_email', 'startupmap_email');
-- ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_ats_provider_check;
-- ALTER TABLE companies ADD CONSTRAINT companies_ats_provider_check CHECK (ats_provider IN (
--   'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'breezy', 'teamtailor',
--   'workday', 'amazon', 'eightfold', 'rippling', 'bamboohr', 'micro1',
--   'hackernews', 'remotive', 'remoteok', 'arbeitnow', 'himalayas', 'jobicy', 'fourdayweek', 'themuse', 'adzuna', 'jooble',
--   'weworkremotely', 'workingnomads', 'hasjob',
--   'indeed_email', 'jsearch', 'googlejobs', 'linkedin_email', 'wttj_email', 'opentrain_email', 'iimjobs_email', 'shine_email',
--   'custom'
-- ));
-- DROP FUNCTION IF EXISTS source_health(timestamptz);
-- NOTIFY pgrst, 'reload schema';
