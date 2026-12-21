// Your own AI keys (Settings > AI keys, migration 039), sealed with AES-256-GCM under RADAR_KEY_ENC_KEY. A key is
// never sent back (the last 4 characters only) and never logged.
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { isSchemaMissing } from '@/lib/supabase/errors';
import type { KeyProvider } from './route';

export const KEY_PROVIDERS = ['gemini', 'anthropic'] as const;
const secret = () => process.env.RADAR_KEY_ENC_KEY?.trim() || '';
export const keysReady = () => secret().length >= 16;

/** Every key this account saved, opened. A key sealed under another secret is skipped. */
export async function loadKeys(supabase: SupabaseClient, userId: string) {
  const out: Partial<Record<KeyProvider, string>> = {};
  if (!keysReady()) return out;
  const { data, error } = await supabase.from('user_ai_keys').select('provider, key_enc').eq('user_id', userId);
  if (error) {
    if (!isSchemaMissing(error)) console.error('[KEYS] read failed for', userId);
    return out;
  }
  for (const r of data || [])
    try {
      out[r.provider as KeyProvider] = decryptSecret(r.key_enc, secret());
    } catch {
      console.error('[KEYS]', userId, r.provider, 'key does not open with this RADAR_KEY_ENC_KEY');
    }
  return out;
}

/** One free call that proves a key works: listing the provider's models. */
export async function checkKey(provider: KeyProvider, key: string): Promise<boolean> {
  const res =
    provider === 'gemini'
      ? await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
          headers: { 'x-goog-api-key': key },
          signal: AbortSignal.timeout(15_000),
        })
      : await fetch('https://api.anthropic.com/v1/models?limit=1', {
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          signal: AbortSignal.timeout(15_000),
        });
  return res.ok;
}

export const sealKey = (key: string) => encryptSecret(key, secret());
export const last4 = (key: string) => key.slice(-4);
