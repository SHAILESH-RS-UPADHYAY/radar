-- Rows as the app saved them under 039, put in just before scripts/test-migrations.sh applies 048 again.
-- supabase/tests/048_ai_providers.sql checks what became of them and takes them out.
INSERT INTO user_profiles (id) VALUES ('old');
INSERT INTO user_ai_keys (user_id, provider, key_enc, last4) VALUES
  ('old', 'anthropic', 'sealed-a', 'aaaa'),
  ('old', 'gemini', 'sealed-g', 'gggg');
