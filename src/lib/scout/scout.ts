// Scout (flag scout, migration 042): your saved searches run on their own (scripts/scout.ts under pm2), and what
// they find waits in the Inbox for a Yes, No or Later. Each found job carries how much of its asks your resume covers
// and two warnings: ghost (listed for weeks, maybe not hiring) and repost (the same role at the same company came
// back under a new id). One digest per account per run. Scout reads only jobs RADAR already scored for you.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { canUse } from '@/lib/plans';

const DAY = 86_400_000;
/** A posting older than this and still listed is flagged as a possible ghost job. */
export const GHOST_DAYS = 30;

export interface SavedSearch {
  id: string;
  user_id: string;
  name: string;
  terms: string[];
  places: string[];
  min_score: number;
  last_run_at: string | null;
}
export interface Candidate {
  id: string;
  job_id: string;
  score: number;
  matching_skills: string[] | null;
  missing_skills: string[] | null;
  jobs: {
    title: string;
    location: string | null;
    work_type: string | null;
    posted_at: string | null;
    created_at: string | null;
    employer: string | null;
    companies: { name: string } | null;
  };
}

const lower = (s: string | null | undefined) => (s || '').toLowerCase();
const roleKey = (c: Candidate) =>
  lower(c.jobs.employer || c.jobs.companies?.name) +
  '|' +
  lower(c.jobs.title)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Whether a job fits a saved search: any of its terms in the title, any of its places in the location. Pure. */
export function fits(search: Pick<SavedSearch, 'terms' | 'places' | 'min_score'>, c: Candidate): boolean {
  if (c.score < search.min_score) return false;
  const title = lower(c.jobs.title);
  if (search.terms.length && !search.terms.some((t) => title.includes(lower(t).trim()))) return false;
  const where = lower(c.jobs.location);
  return (
    !search.places.length ||
    search.places.some((p) => {
      const place = lower(p).trim();
      return place === 'remote' ? c.jobs.work_type === 'remote' || where.includes('remote') : where.includes(place);
    })
  );
}

/** How much of the job's listed asks your resume covers, 0 to 100. Pure. */
export const coverage = (c: Pick<Candidate, 'matching_skills' | 'missing_skills'>) => {
  const have = c.matching_skills?.length || 0;
  const all = have + (c.missing_skills?.length || 0);
  return all ? Math.round((have / all) * 100) : 0;
};

/** Ghost and repost warnings for one job. `seen`: company|title → job ids among your matches. Pure. */
export function warnings(c: Candidate, seen: Map<string, Set<string>>, now: number): string[] {
  const out: string[] = [];
  const since = Date.parse(c.jobs.posted_at || c.jobs.created_at || '');
  if (Number.isFinite(since) && now - since > GHOST_DAYS * DAY) out.push('ghost');
  if ([...(seen.get(roleKey(c)) || [])].some((id) => id !== c.job_id)) out.push('repost');
  return out;
}

/** The dashboard's Recon link: null hides it (flag off for this account, or migration 042 missing); `waiting` is how
 * many new jobs wait in the inbox, null when the count failed. */
export async function reconBadge(supabase: SupabaseClient, userId: string): Promise<{ waiting: number | null } | null> {
  if (!(await flagFor(supabase, userId, 'scout'))) return null;
  const { count, error } = await supabase
    .from('scout_items')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'new');
  if (isSchemaMissing(error)) return null;
  return { waiting: error ? null : (count ?? 0) };
}

/** One Scout run over every saved search. `now` is injectable so tests can move the clock. */
export async function runScout(supabase: SupabaseClient, now = Date.now()) {
  const { data: searches, error } = await supabase.from('saved_searches').select('*').order('user_id').limit(5000);
  if (error) {
    if (isSchemaMissing(error)) return { users: 0, found: 0, skipped: 'migration 042 not applied' };
    throw new Error('scout: ' + error.message);
  }
  const byUser = new Map<string, SavedSearch[]>();
  for (const s of (searches || []) as SavedSearch[]) byUser.set(s.user_id, [...(byUser.get(s.user_id) || []), s]);

  let users = 0;
  let found = 0;
  for (const [userId, list] of byUser) {
    if (!(await flagFor(supabase, userId, 'scout'))) continue;
    if (!(await canUse(supabase, userId, 'scout')).ok) continue;
    users++;
    // Every match of the last 60 days: a repost is spotted against older matches too, not only this run's.
    const { data: rows } = await supabase
      .from('match_scores')
      .select(
        'id, job_id, score, matching_skills, missing_skills, status, created_at, jobs!inner(title, location, work_type, posted_at, created_at, employer, is_active, companies(name))',
      )
      .eq('user_id', userId)
      .gte('created_at', new Date(now - 60 * DAY).toISOString())
      .order('score', { ascending: false })
      .limit(5000);
    const all = (rows || []) as unknown as (Candidate & {
      status: string;
      created_at: string;
      jobs: { is_active: boolean };
    })[];
    const seen = new Map<string, Set<string>>();
    for (const c of all) seen.set(roleKey(c), new Set([...(seen.get(roleKey(c)) || []), c.job_id]));

    const items = new Map<string, Record<string, unknown>>();
    for (const s of list) {
      const since = Date.parse(s.last_run_at || '') || now - 7 * DAY;
      for (const c of all)
        if (
          (c.status === 'new' || c.status === 'saved') &&
          c.jobs.is_active &&
          Date.parse(c.created_at) >= since &&
          !items.has(c.id) &&
          fits(s, c)
        )
          items.set(c.id, {
            user_id: userId,
            search_id: s.id,
            match_id: c.id,
            coverage: coverage(c),
            flags: warnings(c, seen, now),
          });
    }
    if (items.size) {
      const { data: added } = await supabase
        .from('scout_items')
        .upsert([...items.values()], { onConflict: 'user_id,match_id', ignoreDuplicates: true })
        .select('match_id');
      const fresh = (added || []) as { match_id: string }[];
      found += fresh.length;
      if (fresh.length) {
        const top = all.filter((c) => fresh.some((a) => a.match_id === c.id)).slice(0, 3);
        await supabase.from('ops_events').insert({
          user_id: userId,
          source: 'radar',
          kind: 'scout_digest',
          summary:
            `Recon found ${fresh.length} new job${fresh.length > 1 ? 's' : ''} for your saved searches: ` +
            top.map((c) => `${c.jobs.title} at ${c.jobs.employer || c.jobs.companies?.name}`).join('; ') +
            (fresh.length > top.length ? '; more in the Inbox.' : '.'),
          external_id: 'scout:' + new Date(now).toISOString().slice(0, 16),
          occurred_at: new Date(now).toISOString(),
        });
      }
    }
    await supabase
      .from('saved_searches')
      .update({ last_run_at: new Date(now).toISOString() })
      .eq('user_id', userId);
  }
  return { users, found };
}
