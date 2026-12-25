-- 052: outreach. One row per thing you did to reach a job: a LinkedIn message, a cold mail, an application on a site.
-- Every tool that works for you reads this list before it acts and writes to it after. `dedupe_key` is what makes two
-- rows the same act (src/lib/outreach/entry.ts builds it): the kind of act and the person, mail address or job. A
-- second row with the same key is refused by the database, so nothing is logged twice even when two tools race.
-- `agent_keys` holds the personal keys a tool signs in with: only the SHA-256 of a key is kept.
CREATE TABLE IF NOT EXISTS outreach_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('linkedin_dm', 'linkedin_connect', 'linkedin_apply', 'yc_apply', 'careers_apply',
                                     'cold_mail', 'gmail_draft', 'followup', 'other')),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'drafted', 'sent', 'applied', 'replied',
                                     'interview', 'rejected', 'no_reply', 'closed')),
  person_name text,
  person_role text,
  person_profile_url text,
  person_email text,
  company text,
  company_domain text,
  company_careers_url text,
  job_title text,
  job_url text,
  message_summary text,
  message_hash text,
  sent_at timestamptz,
  followup_due date,
  last_reply_at timestamptz,
  notes text,
  tags text[] NOT NULL DEFAULT '{}',
  done_by text NOT NULL DEFAULT 'me',
  -- The same links and names in one spelling, for the check before an act.
  profile_key text,
  email_key text,
  job_key text,
  company_key text,
  dedupe_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS outreach_log_newest_idx ON outreach_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS outreach_log_profile_idx ON outreach_log (user_id, profile_key) WHERE profile_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS outreach_log_email_idx ON outreach_log (user_id, email_key) WHERE email_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS outreach_log_job_idx ON outreach_log (user_id, job_key) WHERE job_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS outreach_log_company_idx ON outreach_log (user_id, company_key) WHERE company_key IS NOT NULL;
ALTER TABLE outreach_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS outreach_log_own_read ON outreach_log;
CREATE POLICY outreach_log_own_read ON outreach_log FOR SELECT TO authenticated
  USING (user_id = (SELECT radar_uid()));

CREATE TABLE IF NOT EXISTS agent_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  last4 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_keys_user_idx ON agent_keys (user_id);
-- No policy: only the server reads this table.
ALTER TABLE agent_keys ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; the outreach list and every agent key go, export the CSV first):
-- DROP TABLE IF EXISTS agent_keys;
-- DROP TABLE IF EXISTS outreach_log;
-- NOTIFY pgrst, 'reload schema';
