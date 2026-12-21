// Plans and their daily limits (flag `plans`, migration 038). The server is the only counter: every counted action
// goes through canUse, which takes one unit from usage_daily or refuses. With the flag off, or before 038, nothing
// is limited and RADAR works as it always has.
import type { SupabaseClient } from '@supabase/supabase-js';
import { flagOn } from '@/lib/flags';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { isAdminEmail } from '@/lib/admin-email';
import { takeUsage, usedToday } from '@/lib/usage';

export const PLANS = ['free', 'overclock', 'admin'] as const;
export type Plan = (typeof PLANS)[number];
export const ACTIONS = ['fill', 'ai', 'hack_tabs', 'saved_search', 'scout'] as const;
export type Action = (typeof ACTIONS)[number];

/** Per day, except hack_tabs (per batch) and saved_search (in total). null: no limit. */
export const LIMITS: Record<Plan, Record<Action, number | null>> = {
  free: { fill: 10, ai: 30, hack_tabs: 3, saved_search: 2, scout: 1 },
  overclock: { fill: 60, ai: 300, hack_tabs: 10, saved_search: 10, scout: 4 },
  admin: { fill: null, ai: null, hack_tabs: null, saved_search: null, scout: null },
};

/** The account's plan: admin for the owner's email, else the stored plan, else free. */
export async function planOf(supabase: SupabaseClient, userId: string): Promise<Plan> {
  const { data, error } = await supabase.from('user_profiles').select('plan, email').eq('id', userId).maybeSingle();
  if (error && !isSchemaMissing(error)) throw new Error('plan: ' + error.message);
  if (isAdminEmail(data?.email)) return 'admin';
  return PLANS.includes(data?.plan) ? (data!.plan as Plan) : 'free';
}

export type Verdict = { ok: true; left: number | null; plan: Plan } | { ok: false; left: 0; plan: Plan; limit: number };

/** Take one unit of a daily action for this account, or refuse when the plan's limit is reached. */
export async function canUse(supabase: SupabaseClient, userId: string, action: Action, n = 1): Promise<Verdict> {
  if (!flagOn('plans')) return { ok: true, left: null, plan: 'admin' };
  const plan = await planOf(supabase, userId);
  const limit = LIMITS[plan][action];
  if (limit == null) return { ok: true, left: null, plan };
  let taken = 0;
  for (; taken < n; taken++) {
    const r = await takeUsage(supabase, userId, action, { user: limit });
    if (r === 'missing') return { ok: true, left: null, plan };
    if (r === 'over') break;
  }
  if (taken < n) return { ok: false, left: 0, plan, limit };
  const { mine } = await usedToday(supabase, userId, action);
  return { ok: true, left: Math.max(0, limit - mine), plan };
}

/** What is left today for every action, for the plan card and the extension. */
export async function remaining(supabase: SupabaseClient, userId: string) {
  const plan = flagOn('plans') ? await planOf(supabase, userId) : 'admin';
  const left: Partial<Record<Action, number | null>> = {};
  for (const a of ACTIONS) {
    const limit = LIMITS[plan][a];
    left[a] = limit == null ? null : Math.max(0, limit - (await usedToday(supabase, userId, a)).mine);
  }
  return { plan, limits: LIMITS[plan], left };
}
