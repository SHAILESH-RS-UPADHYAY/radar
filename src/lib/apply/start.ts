// The last word before RADAR starts a form. HACK, INFILTRATE, ZERO-DAY and /assist all ask for the form's answers first
// (POST /api/apply/prepare), so what is refused here is never filled or sent, whatever the page that asked still shows.
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadApplied, repeatOf, type Listing } from './applied';

/** A tailoring that is this late has no worker behind it: it holds nothing back any more. */
const TAILORING_MS = 30 * 60_000;

/**
 * Why this match's form is not started now, or null: you applied to its posting or its role already, or RADAR is still
 * tailoring the resume for it and the form would get the plain one. Throws when that cannot be read, so nothing starts.
 */
export async function notNow(supabase: SupabaseClient, userId: string, matchId: string): Promise<string | null> {
  const [{ data: match, error }, applied, { data: tailoring }] = await Promise.all([
    supabase
      .from('match_scores')
      .select(
        'job_id, status, jobs!inner(title, employer, external_id, apply_url, resolved_url, companies!inner(name, ats_provider, ats_identifier))',
      )
      .eq('user_id', userId)
      .eq('id', matchId)
      .maybeSingle(),
    loadApplied(supabase, userId),
    // An error here means migration 049 is not applied: then nothing is tailored behind your back.
    supabase
      .from('scout_items')
      .select('id')
      .eq('user_id', userId)
      .eq('match_id', matchId)
      .in('tailor_state', ['queued', 'running'])
      .gte('tailor_at', new Date(Date.now() - TAILORING_MS).toISOString())
      .maybeSingle(),
  ]);
  if (error) throw new Error('Reading the job failed: ' + error.message);
  if (!match) return null; // the caller says so
  const job = (Array.isArray(match.jobs) ? match.jobs[0] : match.jobs) as unknown as Listing;
  const own = { company: job.employer || job.companies?.name || 'this company', title: job.title };
  const sent = match.status === 'applied' ? own : repeatOf(applied, job);
  if (sent) return `Already applied to ${sent.company} · ${sent.title}. RADAR will not send it twice.`;
  if (!tailoring) return null;
  const { data: tailored } = await supabase
    .from('tailored_resumes')
    .select('id')
    .eq('user_id', userId)
    .eq('job_id', match.job_id)
    .maybeSingle();
  return tailored ? null : 'RADAR is still tailoring your resume for this job. Try again in a minute or two.';
}
