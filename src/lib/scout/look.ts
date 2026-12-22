// The looks of Recon's inbox (/recon) as the code names them, and the one an account chose (user_profiles.recon_look,
// migration 047). What each one looks like is in src/components/recon.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';

export const RECON_LOOKS = ['night', 'dossier'] as const;
export type ReconLook = (typeof RECON_LOOKS)[number];
export const isReconLook = (v: unknown): v is ReconLook => RECON_LOOKS.includes(v as ReconLook);

/** `look`: null while the account has not chosen, or when it could not be read. `ready`: false before 047. */
export interface SavedLook {
  look: ReconLook | null;
  ready: boolean;
}

export async function reconLook(supabase: SupabaseClient, userId: string): Promise<SavedLook> {
  const { data, error } = await supabase.from('user_profiles').select('recon_look').eq('id', userId).maybeSingle();
  return { look: isReconLook(data?.recon_look) ? data.recon_look : null, ready: !isSchemaMissing(error) };
}
