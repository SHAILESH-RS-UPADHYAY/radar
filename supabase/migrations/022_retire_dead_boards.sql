-- RADAR: the dead-board rule from 021, corrected.
--
-- 021 called a board dead after 12 reads in one week that all answered 404. A board is read 9 or 10 times a week,
-- so the rule never fired. On 2 December 2026, 51 boards had answered nothing but 404 for a month and every one
-- of them was still read each day.
--
-- The rule now looks at the run of 404s that a board's reads end with: three or more of them, with six or more
-- days between the first and the last. How often a board is read no longer matters.
--
-- A company whose board died has often moved to another one (6 of those 51 had). Its row in the discovery queue
-- goes back to pending and to the front, so the next discovery run reads the company's website again and takes
-- the new board (mayRetarget in src/lib/discovery/run.ts).
CREATE OR REPLACE FUNCTION retire_dead_boards()
RETURNS int
LANGUAGE sql
SET search_path = public
AS $$
  WITH reads AS (
    SELECT company_id, scraped_at, (status = 'failed' AND error_message ~ '\m404\M') AS not_found
    FROM scrape_logs
    WHERE scraped_at > now() - interval '30 days'
  ), last_other AS (
    -- The newest read that was anything but a 404: a success, a timeout, a rate limit.
    SELECT company_id, max(scraped_at) AS at FROM reads WHERE not_found IS NOT TRUE GROUP BY company_id
  ), dead AS (
    SELECT r.company_id
    FROM reads r LEFT JOIN last_other o USING (company_id)
    WHERE o.at IS NULL OR r.scraped_at > o.at
    GROUP BY r.company_id
    HAVING count(*) >= 3 AND max(r.scraped_at) - min(r.scraped_at) >= interval '6 days'
  ), gone AS (
    UPDATE companies c SET is_active = false FROM dead d WHERE c.id = d.company_id AND c.is_active RETURNING c.id
  ), again AS (
    UPDATE discovered_companies q
    SET status = 'pending', attempts = 0, priority = greatest(q.priority, 3), note = 'its board answered 404 for a week'
    FROM gone g WHERE q.company_id = g.id
  )
  SELECT count(*)::int FROM gone;
$$;
