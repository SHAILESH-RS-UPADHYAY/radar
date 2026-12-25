// Your own AI keys (Settings > AI keys, migrations 039 and 048), sealed with AES-256-GCM under RADAR_KEY_ENC_KEY. A key
// is never sent back (the last 4 characters only) and never logged. Until 048 is applied the table holds one Gemini and
// one Anthropic key, without a model, an order or a switch; both shapes work here.
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { log } from '@/lib/log';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { isUuid } from '@/lib/validate';
import { PROVIDERS, type KeyProvider, type SavedKey } from './providers';

/** The providers the table takes before migration 048. */
export const OLD_PROVIDERS = ['gemini', 'anthropic'] as const;
const secret = () => process.env.RADAR_KEY_ENC_KEY?.trim() || '';
export const keysReady = () => secret().length >= 16;

export const sealKey = (key: string) => encryptSecret(key, secret());
export const openKey = (sealed: string) => decryptSecret(sealed, secret());
export const last4 = (key: string) => key.slice(-4);

type Row = SavedKey & { priority: number; key_enc: string };

/** An account's saved keys in its own order, still sealed. `old`: migration 048 is not applied yet. */
export async function savedKeys(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from('user_ai_keys')
    .select(
      'id, provider, label, base_url, model, priority, enabled, pin_tailor, pin_quick, last4, last_used_at, last_error, last_error_at, key_enc',
    )
    .eq('user_id', userId)
    .order('priority')
    .order('created_at')
    .order('id');
  if (!isSchemaMissing(error)) return { rows: (data || []) as Row[], old: false, error };
  const before = await supabase.from('user_ai_keys').select('provider, last4, key_enc').eq('user_id', userId);
  const rows = OLD_PROVIDERS.flatMap((p) => (before.data || []).filter((r) => r.provider === p)).map(
    (r, priority): Row => ({
      ...(r as { provider: KeyProvider; last4: string; key_enc: string }),
      id: r.provider,
      label: null,
      base_url: null,
      model: null,
      priority,
      enabled: true,
      pin_tailor: false,
      pin_quick: false,
      last_used_at: null,
      last_error: null,
      last_error_at: null,
    }),
  );
  return { rows, old: true, error: before.error };
}

export type OwnKey = Omit<Row, 'key_enc'> & { key: string };

/** The keys an AI call may use: switched on, in the account's order, opened. One that does not open is left out. */
export async function loadKeys(supabase: SupabaseClient, userId: string): Promise<OwnKey[]> {
  if (!keysReady()) return [];
  const { rows, error } = await savedKeys(supabase, userId);
  if (error && !isSchemaMissing(error)) {
    log('error', 'KEYS', 'read failed', { user: userId, error: error.message });
    // Not "you have no key": a retry helps, and the Recon queue makes one for a 502.
    throw Object.assign(new Error('Your AI keys could not be read. Try again in a minute.'), { status: 502 });
  }
  return rows.flatMap(({ key_enc, ...row }) => {
    if (!row.enabled || !(row.provider === 'custom' || row.provider in PROVIDERS)) return [];
    try {
      return [{ ...row, key: openKey(key_enc) }];
    } catch {
      log('error', 'KEYS', 'does not open with this RADAR_KEY_ENC_KEY', { user: userId, provider: row.provider });
      return [];
    }
  });
}

/** Write down when a saved key last worked, or why it last failed. Never holds up the call it is about. */
export function noteKey(supabase: SupabaseClient, userId: string, id: string, error?: string) {
  if (!isUuid(id)) return; // before 048 there is nowhere to write it
  const now = new Date().toISOString();
  void supabase
    .from('user_ai_keys')
    .update(error ? { last_error: error.slice(0, 300), last_error_at: now } : { last_used_at: now })
    .eq('user_id', userId)
    .eq('id', id)
    .then(
      (r) => r.error && log('warn', 'KEYS', 'note not written', { error: r.error.message }),
      () => {},
    );
}
