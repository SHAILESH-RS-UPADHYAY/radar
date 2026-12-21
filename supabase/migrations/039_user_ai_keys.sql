-- 039: each account's own AI keys (batch 08, phase 7; flag byo_keys). key_enc is AES-256-GCM sealed by the app
-- under RADAR_KEY_ENC_KEY; the database never sees a plain key. No RLS policy: only the service role reads it.
CREATE TABLE IF NOT EXISTS user_ai_keys (
  user_id text NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gemini', 'anthropic')),
  key_enc text NOT NULL,
  last4 text NOT NULL CHECK (length(last4) <= 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider)
);
ALTER TABLE user_ai_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON user_ai_keys FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (run by hand; deletes every saved key):
-- DROP TABLE IF EXISTS user_ai_keys;
-- NOTIFY pgrst, 'reload schema';
