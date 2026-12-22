// Preferences > Max experience required (batch 10, migration 046): the most years a job may ask for. Discovery, GHOST
// MODE (its Vault picks and ZERO-DAY's queue) and Recon's inbox leave out what asks for more.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isAdminEmail } from '@/lib/admin-email';
import { isSchemaMissing } from '@/lib/supabase/errors';

/** The maximums on offer: where the ranges jobs are stored with end (see bucketOf), so each one holds exactly. */
export const MAX_YEARS = [1, 2, 5] as const;
/** "Any" as stored. NULL is an account that never chose: 2 years for the owner, any for everyone else. */
export const ANY_YEARS = 99;
const OWNER_DEFAULT = 2;

/** One account's maximum, null for any. `ready`: false while it cannot be changed (before migration 046). */
export async function maxYears(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ max: number | null; ready: boolean }> {
  const read = (columns: string) => supabase.from('user_profiles').select(columns).eq('id', userId).maybeSingle();
  let { data, error } = await read('email, max_exp_years');
  const ready = !error;
  if (isSchemaMissing(error)) ({ data, error } = await read('email'));
  if (error) {
    console.error('[MAX-YEARS] the setting could not be read, so nothing is hidden by it:', error.message);
    return { max: null, ready: false };
  }
  const p = data as { email?: string | null; max_exp_years?: number | null } | null;
  const stored = p?.max_exp_years ?? (isAdminEmail(p?.email) ? OWNER_DEFAULT : ANY_YEARS);
  return { max: stored >= ANY_YEARS ? null : stored, ready };
}
