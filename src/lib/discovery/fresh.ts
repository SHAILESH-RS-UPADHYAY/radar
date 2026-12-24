// The new matches of the last two days at or above your Vault bar, by source: the dashboard's count for the last 24
// hours and the admin page's table. Read from the scores RADAR has; no model is asked.
import type { SupabaseClient } from '@supabase/supabase-js';
import { nearPlace } from '@/lib/pipeline/scrape';
import { SOURCE_NAMES } from '@/lib/scraper/catalog';

const DAY = 24 * 3600_000;

export interface FreshRow {
  first_seen_at: string;
  jobs: { location: string | null; companies: { ats_provider: string; country: string | null } };
}
export interface Fresh {
  bar: number;
  /** New in the last 24 hours. */
  total: number;
  /** The newest match of any score; null when there is none. */
  newest: string | null;
  /** Per source, most new first: the last 24 hours, how many of those are in Europe or the Gulf, the day before. */
  sources: { name: string; day: number; near: number; before: number }[];
}

/** Rows of the last 48 hours, counted per source. Pure. */
export function tally(rows: FreshRow[], now = Date.now()): Fresh['sources'] {
  const by = new Map<string, { name: string; day: number; near: number; before: number }>();
  for (const r of rows) {
    const age = now - Date.parse(r.first_seen_at);
    if (!(age >= 0 && age < 2 * DAY)) continue;
    const c = r.jobs.companies;
    const name = (SOURCE_NAMES as Record<string, string>)[c.ats_provider] || c.ats_provider;
    const s = by.get(name) ?? { name, day: 0, near: 0, before: 0 };
    by.set(name, s);
    if (age >= DAY) s.before += 1;
    else {
      s.day += 1;
      if (nearPlace(`${r.jobs.location || ''} ${c.country || ''}`)) s.near += 1;
    }
  }
  return [...by.values()].sort((a, b) => b.day - a.day || b.before - a.before || a.name.localeCompare(b.name));
}

export async function loadFresh(supabase: SupabaseClient, userId: string, bar: number): Promise<Fresh> {
  const since = new Date(Date.now() - 2 * DAY).toISOString();
  const [scored, last] = await Promise.all([
    // ponytail: one request, PostgREST's 1,000 rows; page it if two days ever bring more matches above the bar.
    supabase
      .from('match_scores')
      .select('first_seen_at, jobs!inner(location, companies!inner(ats_provider, country))')
      .eq('user_id', userId)
      .gte('score', bar)
      .gte('first_seen_at', since)
      .limit(1000),
    supabase
      .from('match_scores')
      .select('first_seen_at')
      .eq('user_id', userId)
      .order('first_seen_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (scored.error) throw new Error('Counting new matches failed: ' + scored.error.message);
  const sources = tally((scored.data || []) as unknown as FreshRow[]);
  return {
    bar,
    total: sources.reduce((n, s) => n + s.day, 0),
    newest: (last.data as { first_seen_at?: string } | null)?.first_seen_at ?? null,
    sources,
  };
}
