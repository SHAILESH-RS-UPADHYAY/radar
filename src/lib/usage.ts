// The daily usage meter (usage_daily, migration 036). The database is the only counter, so two runs at once cannot
// both take the last unit.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';

/** UTC day, as the meter keys it. */
export const usageDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

/**
 * Take one unit of today's allowance for this account (and of everyone's total), or nothing. 'missing' means the
 * meter's migration is not applied: the caller treats the feature as off.
 */
export async function takeUsage(
  supabase: SupabaseClient,
  userId: string,
  action: string,
  caps: { user?: number | null; total?: number | null } = {},
): Promise<'ok' | 'over' | 'missing'> {
  const { data, error } = await supabase.rpc('take_usage', {
    uid: userId,
    act: action,
    user_cap: caps.user ?? null,
    total_cap: caps.total ?? null,
  });
  if (error) {
    if (isSchemaMissing(error)) return 'missing';
    throw new Error('usage meter: ' + error.message);
  }
  return data ? 'ok' : 'over';
}

/** What this account and everyone together have used today. Zeroes when the meter is not there yet. */
export async function usedToday(supabase: SupabaseClient, userId: string, action: string) {
  const { data, error } = await supabase
    .from('usage_daily')
    .select('user_id, count')
    .eq('action', action)
    .eq('day', usageDay())
    .in('user_id', [userId, '*']);
  if (error && !isSchemaMissing(error)) throw new Error('usage meter: ' + error.message);
  const of = (id: string) => (data || []).find((r) => r.user_id === id)?.count ?? 0;
  return { mine: of(userId) as number, everyone: of('*') as number };
}
