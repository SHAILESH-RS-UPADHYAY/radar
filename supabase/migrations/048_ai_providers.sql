-- 048: AI keys for many providers, in the account's own order (batch 12, phase 4; flag byo_keys). 039's table grows in
-- place: any number of keys, each with a model, a place in the order, a switch, a pin per task, and when it last
-- worked or failed. Keys saved before this keep working in the order they had: Gemini first, then Anthropic. Until this
-- runs, Settings offers those two only.
ALTER TABLE user_ai_keys
  ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS label text CHECK (length(label) BETWEEN 1 AND 40),
  ADD COLUMN IF NOT EXISTS base_url text CHECK (base_url ~ '^https://' AND length(base_url) <= 200),
  ADD COLUMN IF NOT EXISTS model text CHECK (length(model) BETWEEN 1 AND 120),
  ADD COLUMN IF NOT EXISTS priority integer,
  ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pin_tailor boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pin_quick boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_used_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error text CHECK (length(last_error) <= 300),
  ADD COLUMN IF NOT EXISTS last_error_at timestamptz;

-- Only rows without a place yet, so running this twice never undoes an order the account chose.
UPDATE user_ai_keys SET priority = CASE provider WHEN 'gemini' THEN 0 ELSE 1 END WHERE priority IS NULL;
ALTER TABLE user_ai_keys ALTER COLUMN priority SET DEFAULT 0, ALTER COLUMN priority SET NOT NULL;

-- Several keys per provider: the row has its own id now.
ALTER TABLE user_ai_keys DROP CONSTRAINT IF EXISTS user_ai_keys_pkey;
ALTER TABLE user_ai_keys ADD CONSTRAINT user_ai_keys_pkey PRIMARY KEY (id);

ALTER TABLE user_ai_keys DROP CONSTRAINT IF EXISTS user_ai_keys_provider_check;
ALTER TABLE user_ai_keys ADD CONSTRAINT user_ai_keys_provider_check CHECK (provider IN
  ('groq', 'gemini', 'anthropic', 'openai', 'openrouter', 'mistral', 'deepseek', 'together', 'cerebras', 'xai', 'custom'));
-- A custom server needs a name, an address and a model; a built-in provider's address is in the code, never here.
ALTER TABLE user_ai_keys DROP CONSTRAINT IF EXISTS user_ai_keys_custom_check;
ALTER TABLE user_ai_keys ADD CONSTRAINT user_ai_keys_custom_check CHECK (
  CASE WHEN provider = 'custom' THEN num_nulls(label, base_url, model) = 0 ELSE base_url IS NULL END);

CREATE INDEX IF NOT EXISTS user_ai_keys_order ON user_ai_keys (user_id, priority);
-- One pinned key per task.
CREATE UNIQUE INDEX IF NOT EXISTS user_ai_keys_pin_tailor ON user_ai_keys (user_id) WHERE pin_tailor;
CREATE UNIQUE INDEX IF NOT EXISTS user_ai_keys_pin_quick ON user_ai_keys (user_id) WHERE pin_quick;

-- Only the service role has rights on this table (039). The policy is the second wall: if a client key is ever granted
-- any, it reads and writes its own account's rows and no others.
REVOKE ALL ON user_ai_keys FROM anon, authenticated;
DROP POLICY IF EXISTS user_ai_keys_own ON user_ai_keys;
CREATE POLICY user_ai_keys_own ON user_ai_keys FOR ALL TO authenticated
  USING (user_id = (SELECT radar_uid()))
  WITH CHECK (user_id = (SELECT radar_uid()));

NOTIFY pgrst, 'reload schema';

-- 039's table holds one Gemini and one Anthropic key per account: the rollback keeps the first of each and deletes
-- every other saved key.
-- ROLLBACK (run by hand):
-- DROP POLICY IF EXISTS user_ai_keys_own ON user_ai_keys;
-- DELETE FROM user_ai_keys k WHERE provider NOT IN ('gemini', 'anthropic') OR EXISTS (
--   SELECT 1 FROM user_ai_keys b WHERE b.user_id = k.user_id AND b.provider = k.provider
--     AND (b.priority, b.created_at, b.id) < (k.priority, k.created_at, k.id));
-- DROP INDEX IF EXISTS user_ai_keys_order, user_ai_keys_pin_tailor, user_ai_keys_pin_quick;
-- ALTER TABLE user_ai_keys DROP CONSTRAINT IF EXISTS user_ai_keys_custom_check;
-- ALTER TABLE user_ai_keys DROP CONSTRAINT IF EXISTS user_ai_keys_provider_check;
-- ALTER TABLE user_ai_keys ADD CONSTRAINT user_ai_keys_provider_check CHECK (provider IN ('gemini', 'anthropic'));
-- ALTER TABLE user_ai_keys DROP CONSTRAINT IF EXISTS user_ai_keys_pkey;
-- ALTER TABLE user_ai_keys ADD CONSTRAINT user_ai_keys_pkey PRIMARY KEY (user_id, provider);
-- ALTER TABLE user_ai_keys DROP COLUMN IF EXISTS id, DROP COLUMN IF EXISTS label, DROP COLUMN IF EXISTS base_url,
--   DROP COLUMN IF EXISTS model, DROP COLUMN IF EXISTS priority, DROP COLUMN IF EXISTS enabled,
--   DROP COLUMN IF EXISTS pin_tailor, DROP COLUMN IF EXISTS pin_quick, DROP COLUMN IF EXISTS last_used_at,
--   DROP COLUMN IF EXISTS last_error, DROP COLUMN IF EXISTS last_error_at;
-- NOTIFY pgrst, 'reload schema';
