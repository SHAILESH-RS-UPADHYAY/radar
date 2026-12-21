// A feature switched on for one account from the admin page (user_profiles.flags, migration 040), on top of the
// server-wide RADAR_FLAGS. Before 040, only RADAR_FLAGS counts.
import type { SupabaseClient } from '@supabase/supabase-js';
import { flagOn, type Flag } from '@/lib/flags';

export async function flagFor(supabase: SupabaseClient, userId: string, flag: Flag): Promise<boolean> {
  if (flagOn(flag)) return true;
  const { data, error } = await supabase.from('user_profiles').select('flags').eq('id', userId).maybeSingle();
  return !error && Array.isArray(data?.flags) && data.flags.includes(flag);
}

/** Whether any account has this feature switched on for it alone (for server-wide jobs such as the scrape). */
export async function anyoneHas(supabase: SupabaseClient, flag: Flag): Promise<boolean> {
  if (flagOn(flag)) return true;
  const { data, error } = await supabase.from('user_profiles').select('id').contains('flags', [flag]).limit(1);
  return !error && !!data?.length;
}
