// What Recon's page shows beside its inbox: the header's last run and tailored count, and the selected job's detail.
// Read only. The inbox itself (rows, filters, decisions) is scout.ts and /api/scout/inbox.
import type { SupabaseClient } from '@supabase/supabase-js';
import { jobGist } from '@/lib/apply/jd';
import { isAiCompany } from '@/lib/scraper/ai-companies';

/** "06:57 UTC", with the day in front when it was not today. Null before the first run. Pure. */
export function runLabel(iso: string | null | undefined, now = new Date()): string | null {
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime())) return null;
  const time = at.toISOString().slice(11, 16) + ' UTC';
  if (at.toISOString().slice(0, 10) === now.toISOString().slice(0, 10)) return time;
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ', ' + time;
}

/**
 * When Recon last ran, and how many jobs you said yes to have a tailored resume. Null is "not known": the page shows
 * a dash for it and works without it.
 */
export async function reconHeader(supabase: SupabaseClient, userId: string) {
  const [run, tailored] = await Promise.all([
    supabase.from('source_state').select('synced_at').eq('source', 'scout_worker').maybeSingle(),
    supabase
      .from('scout_items')
      .select('id, match_scores!inner(jobs!inner(tailored_resumes!inner(id)))', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'yes')
      .eq('match_scores.jobs.tailored_resumes.user_id', userId),
  ]);
  return { lastRun: runLabel(run.data?.synced_at), tailored: tailored.error ? null : (tailored.count ?? null) };
}

export interface JobDetail {
  /** Skills the job asks for that you have, and that you do not. */
  have: string[];
  missing: string[];
  postedAt: string | null;
  /** What the job is, in the posting's own words. */
  summary: string | null;
  /** At a company on RADAR's AI list. */
  ai: boolean;
}

/** The detail of one of your matches; `data` is null when it is not yours or gone. */
export async function jobDetail(supabase: SupabaseClient, userId: string, matchId: string) {
  const { data, error } = await supabase
    .from('match_scores')
    .select(
      'matching_skills, missing_skills, jobs!inner(description, posted_at, employer, companies(name, ats_provider, ats_identifier))',
    )
    .eq('user_id', userId)
    .eq('id', matchId)
    .maybeSingle();
  if (error || !data) return { data: null, error };
  const job = data.jobs as unknown as {
    description: string | null;
    posted_at: string | null;
    employer: string | null;
    companies: { name: string; ats_provider: string | null; ats_identifier: string | null } | null;
  };
  const board = job.companies;
  const detail: JobDetail = {
    have: data.matching_skills || [],
    missing: data.missing_skills || [],
    postedAt: job.posted_at,
    summary: jobGist(job.description || ''),
    ai: isAiCompany({
      provider: board?.ats_provider,
      identifier: board?.ats_identifier,
      name: job.employer || board?.name,
    }),
  };
  return { data: detail, error: null };
}
