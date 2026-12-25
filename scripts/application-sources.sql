-- How many applications each source has. Read only. Run it before and after migration 053: before, every row says
-- '(not set)'. The total must be the same both times. `radar_found_no_mark` counts applications to a posting RADAR
-- listed itself that carry no mark of how they were sent: 053 puts them under manual.
SELECT
  CASE WHEN grouping(coalesce(to_jsonb(m) ->> 'source', '(not set)')) = 1 THEN 'total'
       ELSE coalesce(to_jsonb(m) ->> 'source', '(not set)') END AS source,
  count(*) AS applications,
  count(*) FILTER (WHERE to_jsonb(m) -> 'other_sources' @> '["gmail"]') AS also_in_gmail,
  count(*) FILTER (
    WHERE j.external_id NOT LIKE 'mail:%' AND j.external_id NOT LIKE 'page:%'
      AND m.sent_answers IS NULL AND m.resume_version_id IS NULL AND m.notes IS NULL
      AND NOT EXISTS (SELECT 1 FROM apply_queue q WHERE q.match_id = m.id AND q.status = 'submitted')
      AND NOT EXISTS (SELECT 1 FROM ops_events e WHERE e.match_id = m.id AND e.source = 'gmail' AND e.occurred_at = m.applied_at)
  ) AS radar_found_no_mark
FROM match_scores m
JOIN jobs j ON j.id = m.job_id
WHERE m.status = 'applied'
GROUP BY ROLLUP (coalesce(to_jsonb(m) ->> 'source', '(not set)'))
ORDER BY grouping(coalesce(to_jsonb(m) ->> 'source', '(not set)')), 1;
