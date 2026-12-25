// The account's home country, from onboarding (user_profiles.country). "Abroad" is read against it.
import type { SupabaseClient } from '@supabase/supabase-js';
import { homeOf } from '@/lib/geo/city-companies';

/** India when the country is unknown or cannot be read, as before accounts had a home of their own. */
export async function homeCountry(supabase: SupabaseClient, userId: string): Promise<string> {
  const { data, error } = await supabase.from('user_profiles').select('country').eq('id', userId).maybeSingle();
  if (error) console.error('[HOME] the country could not be read, India is taken:', error.message);
  return homeOf((data as { country?: string | null } | null)?.country);
}
