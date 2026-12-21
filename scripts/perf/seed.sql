-- Rows shaped like the live database on 2026-12-13 (74k jobs, 45% of them closed, most matches on one account), a
-- little larger. For timing queries on the throwaway Postgres of scripts/test-migrations.sh. Never run on a real one.
INSERT INTO companies (name, careers_url, category, ats_provider, ats_identifier)
SELECT 'Company ' || g, 'https://c' || g || '.example/careers', 'Startup',
       (ARRAY['greenhouse', 'lever', 'ashby', 'workable', 'linkedin_email'])[1 + g % 5], 'c' || g
  FROM generate_series(1, 3000) g;
INSERT INTO companies (name, careers_url, category) VALUES ('Your finds', 'https://example.com', 'Startup');

WITH c AS (SELECT id, row_number() OVER () AS n FROM companies WHERE name <> 'Your finds')
INSERT INTO jobs (company_id, external_id, title, description, location, work_type, apply_url, is_active,
                  scraped_at, posted_at, closed_at, verified_at)
SELECT c.id, 'e' || g, 'Engineer ' || g, repeat(md5(g::text), 90),
       (ARRAY['Bangalore', 'Remote', 'Berlin, Germany', 'Pune', 'Remote - United States'])[1 + g % 5],
       (ARRAY['in-office', 'remote', 'hybrid'])[1 + g % 3], 'https://c' || (g % 3000) || '.example/jobs/' || g,
       g % 100 >= 45,
       now() - (g % 60) * interval '1 day', now() - (g % 40) * interval '1 day',
       CASE WHEN g % 100 < 20 THEN now() - (g % 50) * interval '1 day' END,
       CASE WHEN g % 100 >= 45 AND g % 3 = 0 THEN now() - (g % 12) * interval '1 hour' END
  FROM generate_series(1, 120000) g
  JOIN c ON c.n = 1 + g % 3000;

INSERT INTO user_profiles (id, email, full_name, location) VALUES
  ('user_owner', 'owner@example.com', 'Owner', 'Pune, Remote'),
  ('user_two', 'two@example.com', 'Two', 'Bangalore'),
  ('user_three', 'three@example.com', 'Three', 'Remote');

-- Owner: 100k matches. The other two: 50k each. Most are new; a closed job's match is mostly retired already, and
-- 2% of closed jobs still carry a new or saved match (what retireClosedMatches has to find).
WITH j AS (SELECT id, is_active, row_number() OVER (ORDER BY external_id) AS n FROM jobs)
INSERT INTO match_scores (user_id, job_id, score, status, auto_saved, retired_at, retired_from, first_seen_at)
SELECT u.id, j.id, 30 + (j.n * 7 + u.k) % 70,
       CASE WHEN NOT j.is_active AND j.n % 50 <> 0 THEN 'dismissed'
            WHEN j.n % 250 = 0 THEN 'applied'
            WHEN j.n % 12 = 0 THEN 'saved'
            ELSE 'new' END,
       j.n % 24 = 0,
       CASE WHEN NOT j.is_active AND j.n % 50 <> 0 AND j.n % 3 = 0 THEN now() - interval '2 days' END,
       CASE WHEN NOT j.is_active AND j.n % 50 <> 0 AND j.n % 3 = 0 THEN 'new' END,
       now() - (j.n % 30) * interval '1 day'
  FROM j
  JOIN (VALUES ('user_owner', 0, 100000), ('user_two', 1, 50000), ('user_three', 2, 50000)) u(id, k, take)
    ON j.n % 120000 < u.take + u.k * 20000 AND j.n % 120000 >= u.k * 20000;

-- A few retired matches whose job is open again (what reviveReopenedMatches has to find).
UPDATE match_scores m SET status = 'dismissed', retired_at = now(), retired_from = 'new'
  FROM jobs j WHERE j.id = m.job_id AND j.is_active AND m.status = 'new' AND m.score = 31;

ANALYZE;
