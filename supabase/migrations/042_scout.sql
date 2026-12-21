-- 042: Scout (batch 08, phase 10; flag scout). Saved searches per account, and the Inbox of jobs each run finds:
-- how much of the job's asks your resume covers, ghost and repost flags, and your Yes / No / Later.
CREATE TABLE IF NOT EXISTS saved_searches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  terms text[] NOT NULL DEFAULT '{}',
  places text[] NOT NULL DEFAULT '{}',
  min_score int NOT NULL DEFAULT 60 CHECK (min_score BETWEEN 0 AND 100),
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON saved_searches (user_id);

CREATE TABLE IF NOT EXISTS scout_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  search_id uuid REFERENCES saved_searches(id) ON DELETE SET NULL,
  match_id uuid NOT NULL REFERENCES match_scores(id) ON DELETE CASCADE,
  coverage int NOT NULL DEFAULT 0 CHECK (coverage BETWEEN 0 AND 100),
  flags text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'yes', 'no', 'later')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  UNIQUE (user_id, match_id)
);
CREATE INDEX IF NOT EXISTS idx_scout_items_inbox ON scout_items (user_id, status, created_at DESC);

ALTER TABLE saved_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE scout_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS saved_searches_own_read ON saved_searches;
DROP POLICY IF EXISTS scout_items_own_read ON scout_items;
CREATE POLICY saved_searches_own_read ON saved_searches FOR SELECT TO authenticated USING (user_id = radar_uid());
CREATE POLICY scout_items_own_read ON scout_items FOR SELECT TO authenticated USING (user_id = radar_uid());

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; deletes saved searches and the Inbox, never a match or an application):
-- DROP TABLE IF EXISTS scout_items;
-- DROP TABLE IF EXISTS saved_searches;
-- NOTIFY pgrst, 'reload schema';
