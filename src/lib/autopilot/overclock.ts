// OVERCLOCK: tailor the resume for one near-miss job, project its new score, and move it to the Vault when
// the projection clears the bar. One tailored resume per user and job (table tailored_resumes, migration 005).
// The model only plans (order and a few word swaps); applyPlan carries the plan out on the master resume with a
// fact check, so the tailored resume keeps the original's facts, entries, lines and look. The cover letter is written at
// the same time (letter.ts).
// Used by the OVERCLOCK button (POST /api/overclock), by auto-OVERCLOCK in the daily autopilot and by a Yes in Recon.

/* eslint-disable @typescript-eslint/no-explicit-any */

import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { toPortfolio } from '@/lib/resume/profile';
import {
  atsCoverage,
  planTailoring,
  projectScore,
  Resume,
  resumeToText,
  structureResume,
  TailorError,
  tailorInput,
  type TailoredResume,
  type TailorOutput,
} from '@/lib/ai/tailor';
import { applyPlan, unmatched } from '@/lib/resume/master';
import { lineCounter } from '@/lib/resume/pdf';
import { extractSkills } from '@/lib/scraper/utils';
import { guardPosting } from '@/lib/vault/posting-guard';
import { withAccount } from '@/lib/ai/route';
import { OVERCLOCK_MIN } from '@/components/dashboard/types';
import { appliedTo, loadApplied } from '@/lib/apply/applied';
import { maxYears } from '@/lib/discovery/max-years';
import { overMaxStored } from '@/lib/experience';
import { log } from '@/lib/log';
import { writeLetter } from './letter';

const TAILORED_COLUMNS = 'id, job_id, content, base_score, projected_score, model, created_at';

interface TailoredRow {
  id: string;
  job_id: string;
  content: string;
  base_score: number | null;
  projected_score: number | null;
  model: string | null;
  created_at: string;
}

/** What OVERCLOCK stores besides the model's tailoring. */
export interface TailorChecks {
  /** The posting's skills an ATS finds in the tailored text. */
  ats?: ReturnType<typeof atsCoverage>;
  /** Lines in the posting that addressed an AI and were kept out of the prompt. */
  flagged?: string[];
}

/** What the browser gets for a tailored resume. */
export interface TailoredView extends TailorOutput, TailorChecks {
  id: string;
  jobId: string;
  baseScore: number | null;
  projectedScore: number | null;
  model: string | null;
  createdAt: string;
}

export function toView(row: TailoredRow): TailoredView {
  const out = JSON.parse(row.content) as TailorOutput & TailorChecks;
  return {
    ...out,
    cover_letter: out.cover_letter || '', // tailorings made before cover letters existed
    id: row.id,
    jobId: row.job_id,
    baseScore: row.base_score,
    projectedScore: row.projected_score,
    model: row.model,
    createdAt: row.created_at,
  };
}

/** A user's tailored resume by id, or null when it does not exist or belongs to someone else. */
export async function loadTailored(supabase: SupabaseClient, userId: string, id: string) {
  return supabase.from('tailored_resumes').select(TAILORED_COLUMNS).eq('user_id', userId).eq('id', id).maybeSingle();
}

export const MIGRATION_HINT = 'OVERCLOCK needs migration 005. Run supabase/migrations/005_sources_ops_overclock.sql.';

/** A request OVERCLOCK cannot serve, with the HTTP status that says why. */
export class OverclockError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** Resumes being read right now: jobs tailored side by side for one account share the reading. */
const reading = new Map<string, Promise<TailoredResume>>();

/**
 * The user's master resume: the stored one while it still matches the resume text word for word, otherwise one
 * read from the text by the AI, checked word for word and stored. Throws a 400 when the AI cannot copy it exactly.
 */
export async function masterResume(
  supabase: SupabaseClient,
  userId: string,
  resumeText: string,
): Promise<TailoredResume> {
  const { data } = await supabase.from('user_profiles').select('master_resume').eq('id', userId).maybeSingle();
  const stored = Resume.safeParse(data?.master_resume);
  if (stored.success && !unmatched(stored.data, resumeText).length) return stored.data;
  const key = userId + '\n' + resumeText;
  const running = reading.get(key);
  if (running) return running;
  const read = readResume(supabase, userId, resumeText).finally(() => reading.delete(key));
  reading.set(key, read);
  return read;
}

async function readResume(supabase: SupabaseClient, userId: string, resumeText: string): Promise<TailoredResume> {
  // A word off can be one bad reply. The same twice is the resume.
  for (let attempt = 0; ; attempt++) {
    const read = await structureResume(resumeText);
    const missing = unmatched(read, resumeText);
    if (!missing.length) {
      await supabase.from('user_profiles').update({ master_resume: read }).eq('id', userId);
      return read;
    }
    console.warn('[OVERCLOCK] the resume read back differently:', missing.slice(0, 3));
    if (attempt)
      throw new OverclockError(
        'RADAR could not copy your resume word for word, so it will not tailor it. Upload a text-based PDF in Preferences.',
        400,
      );
  }
}

/**
 * Tailor the resume for one of the user's matches. Returns the cached version unless `force`. A cover letter that could
 * not be written leaves `cover_letter` empty and the rest as it is.
 * With `scoreLater` it returns as soon as the resume and the letter are saved and adds the projected score afterwards:
 * the free embedding quota can hold that number back for a minute or more.
 * Throws OverclockError / TailorError (both carry an HTTP status).
 */
export async function overclockMatch(
  supabase: SupabaseClient,
  userId: string,
  matchId: string,
  { force = false, scoreLater = false } = {},
): Promise<{ view: TailoredView; movedToVault: boolean }> {
  // What each step took, for the log.
  const started = performance.now();
  const ms: Record<string, number> = {};
  const timed = async <T>(step: string, work: Promise<T>) => {
    const from = performance.now();
    return work.finally(() => (ms[step] = Math.round(performance.now() - from)));
  };
  const { data: match, error: matchErr } = await supabase
    .from('match_scores')
    .select(
      'id, score, job_id, resume_version_id, jobs!inner(id, title, description, location, work_type, skills, experience_required, employer, company_id, companies!inner(name, category))',
    )
    .eq('user_id', userId)
    .eq('id', matchId)
    .maybeSingle();
  if (matchErr) throw new OverclockError(matchErr.message, 500);
  if (!match) throw new OverclockError('Match not found', 404);

  // The resume that went out with an application is a record: a new one would change what the employer holds.
  if (force && match.resume_version_id)
    throw new OverclockError('This resume went out with your application, so it stays exactly as sent.', 409);

  if (!force) {
    const { data: cached, error } = await supabase
      .from('tailored_resumes')
      .select(TAILORED_COLUMNS)
      .eq('user_id', userId)
      .eq('job_id', match.job_id)
      .maybeSingle();
    if (isSchemaMissing(error)) throw new OverclockError(MIGRATION_HINT, 503);
    if (error) throw new OverclockError(error.message, 500);
    if (cached) return { view: toView(cached), movedToVault: false };
  }

  const { data: profile, error: profileErr } = await supabase
    .from('user_profiles')
    .select('skills, resume_text, current_role, location, is_fresher, experience_years, vault_min_score, auto_vault')
    .eq('id', userId)
    .maybeSingle();
  if (profileErr) throw new OverclockError(profileErr.message, 500);
  if (!profile?.resume_text) throw new OverclockError('Upload your resume in Preferences first.', 400);

  const job = (Array.isArray(match.jobs) ? match.jobs[0] : match.jobs) as any;
  const company = (Array.isArray(job.companies) ? job.companies[0] : job.companies) as {
    name: string;
    category: string;
  };
  const employer = job.employer || company.name;
  const [{ data: dream }, { data: extra }, master] = await Promise.all([
    supabase
      .from('user_dream_companies')
      .select('company_id')
      .eq('user_id', userId)
      .eq('company_id', job.company_id)
      .maybeSingle(),
    // Portfolio arrives with migration 008; before it the read fails quietly and tailoring goes on without it.
    supabase.from('user_profiles').select('portfolio').eq('id', userId).maybeSingle(),
    timed('resume', masterResume(supabase, userId, profile.resume_text)),
  ]);
  const input = tailorInput(
    master,
    profile,
    { ...job, company: employer },
    extra?.portfolio ? toPortfolio(extra.portfolio) : null,
  );
  const facts = [profile.resume_text, ...(profile.skills || []), (profile.experience_years ?? 0) + ' years'].join('\n');
  // Neither needs the other, so neither waits for the other, and a letter that failed does not cost the resume. With
  // `force` it does: the version it would replace has its letter.
  const [{ plan, model }, letter] = await Promise.all([
    timed('plan', planTailoring(input)),
    timed('letter', writeLetter(input, { company: employer, title: job.title, facts })).catch((err) => {
      if (force) throw err;
      log('warn', 'OVERCLOCK', 'no letter', { error: (err as Error).message });
      return '';
    }),
  ]);
  // A swap or an added skill may not push a line onto a new one: the page is full.
  const count = await lineCounter(master);
  const done = applyPlan(master, plan, {
    posting: [job.title, ...(job.skills || []), guardPosting(job.description).text].join('\n'),
    company: employer,
    skills: profile.skills || [],
    fits: (id, before, after) => count(id, after) <= count(id, before),
  });
  const output: TailorOutput = {
    resume: done.resume,
    gaps: plan.gaps,
    changes: done.changes,
    edits: done.edits,
    moves: done.moves,
    skipped: done.skipped,
    cover_note: plan.cover_note,
    cover_letter: letter,
  };
  const tailoredText = resumeToText(output.resume);
  // A failed projection must not throw away a tailoring that has already been paid for.
  const project = () =>
    timed(
      'score',
      projectScore({
        currentScore: match.score,
        originalText: profile.resume_text,
        tailoredText,
        profile,
        job,
        jobId: job.id,
        isDreamCompany: !!dream,
        companyCategory: company.category,
      }).catch((err) => {
        console.warn('[OVERCLOCK] projection failed:', err instanceof Error ? err.message : err);
        return null;
      }),
    );
  const projected = scoreLater ? null : await project();
  const checks: TailorChecks = {
    ats: atsCoverage(tailoredText, [...(job.skills || []), ...extractSkills(job.description || '')]),
    flagged: guardPosting(job.description).flagged,
  };
  // One made meanwhile (INFILTRATE next to the Recon worker) stays unless you asked for a new one: it may have gone out.
  const { data: saved, error } = await supabase
    .from('tailored_resumes')
    .upsert(
      {
        user_id: userId,
        job_id: job.id,
        content: JSON.stringify({ ...output, ...checks }),
        gaps: output.gaps,
        base_score: match.score,
        projected_score: projected,
        model,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,job_id', ignoreDuplicates: !force },
    )
    .select(TAILORED_COLUMNS)
    .maybeSingle();
  if (isSchemaMissing(error)) throw new OverclockError(MIGRATION_HINT, 503);
  if (error) throw new OverclockError(error.message, 500);
  const { data: row, error: rowError } = saved
    ? { data: saved, error: null }
    : await supabase
        .from('tailored_resumes')
        .select(TAILORED_COLUMNS)
        .eq('user_id', userId)
        .eq('job_id', job.id)
        .single();
  if (rowError) throw new OverclockError(rowError.message, 500);
  log('info', 'OVERCLOCK', 'tailored', { model, ms: { ...ms, total: Math.round(performance.now() - started) } });
  if (scoreLater && saved)
    void project()
      .then(async (score) => {
        if (score === null) return;
        await supabase
          .from('tailored_resumes')
          .update({ projected_score: score })
          .eq('user_id', userId)
          .eq('id', saved.id);
        log('info', 'OVERCLOCK', 'score added', { ms: ms.score });
      })
      .catch((err) => console.warn('[OVERCLOCK] score not added:', (err as Error).message));

  // A tailored version that clears the Vault bar moves a still-new match into the Vault.
  let movedToVault = false;
  if (projected !== null && profile.auto_vault !== false && projected >= (profile.vault_min_score ?? 80)) {
    const { data: moved } = await supabase
      .from('match_scores')
      .update({ status: 'saved', auto_saved: true, status_changed_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('id', match.id)
      .eq('status', 'new')
      .select('id');
    movedToVault = !!moved?.length;
  }
  return { view: toView(row), movedToVault };
}

// One tailoring (AI call + projection) can take well over a minute; never start one that cannot finish.
const TAILOR_BUDGET_MS = 110_000;
// The best near misses worth a tailoring that a run tries for one user, and how many it reads at a time.
const NEAR = 50;
const NEAR_PAGE = 100;

/**
 * Auto-OVERCLOCK for everyone who switched it on (migration 007): the best untailored Discovery matches from 50 up to
 * each user's Vault bar, up to each
 * user's daily cap. The cap counts every tailoring in the last 24h, manual ones included — it is a spend limit.
 */
export async function autoOverclockAll(supabase: SupabaseClient, deadline: number) {
  const summary = { users: 0, tailored: 0, movedToVault: 0, stopped: null as string | null };
  const { data: users, error } = await supabase
    .from('user_profiles')
    .select('id, overclock_daily_cap, vault_min_score')
    .eq('auto_overclock', true);
  if (error) return summary; // before migration 007 nobody can have it on
  summary.users = users?.length ?? 0;

  for (const user of users || []) {
    const { count } = await supabase
      .from('tailored_resumes')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
    let left = (user.overclock_daily_cap ?? 5) - (count ?? 0);
    if (left <= 0) continue;

    // Not worth a tailoring: a role you applied to already (Gmail finds and rejections too), which is never sent again,
    // and a job over your max experience, which Discovery hides.
    const applied = await loadApplied(supabase, user.id).catch(() => null);
    if (!applied) continue;
    const { max } = await maxYears(supabase, user.id);
    const skip = (m: { jobs: unknown }) => {
      const j = (Array.isArray(m.jobs) ? m.jobs[0] : m.jobs) as {
        title: string;
        employer: string | null;
        experience_required: string | null;
        companies: { name: string } | { name: string }[];
      };
      const c = Array.isArray(j.companies) ? j.companies[0] : j.companies;
      return (
        !!appliedTo(applied, j.employer || c?.name || '', j.title) ||
        !!overMaxStored(j.title, j.experience_required, max)
      );
    };

    // Read on past the ones it skips: they stay at the top of the list, and would fill it on every run.
    const near: { id: string }[] = [];
    for (let from = 0; near.length < NEAR; from += NEAR_PAGE) {
      const { data: page } = await supabase
        .from('match_scores')
        .select('id, job_id, jobs!inner(is_active, title, employer, experience_required, companies!inner(name))')
        .eq('user_id', user.id)
        .eq('status', 'new')
        .gte('score', OVERCLOCK_MIN)
        .lt('score', user.vault_min_score ?? 80)
        .eq('jobs.is_active', true)
        .order('score', { ascending: false })
        .order('id')
        .range(from, from + NEAR_PAGE - 1);
      const open = (page || []).filter((m) => !skip(m));
      const { data: done } = await supabase
        .from('tailored_resumes')
        .select('job_id')
        .eq('user_id', user.id)
        .in(
          'job_id',
          open.map((m) => m.job_id),
        );
      const tailoredJobs = new Set((done || []).map((d) => d.job_id));
      near.push(...open.filter((m) => !tailoredJobs.has(m.job_id)));
      if ((page?.length || 0) < NEAR_PAGE) break;
    }

    for (const m of near) {
      if (left <= 0) break;
      if (Date.now() > deadline - TAILOR_BUDGET_MS) return summary;
      try {
        const { movedToVault } = await withAccount(
          supabase,
          user.id,
          () => overclockMatch(supabase, user.id, m.id),
          'tailor',
        );
        summary.tailored += 1;
        if (movedToVault) summary.movedToVault += 1;
        left -= 1;
      } catch (err) {
        const status = err instanceof TailorError || err instanceof OverclockError ? err.status : 500;
        console.warn('[AUTO-OVERCLOCK]', user.id, m.id, status, err instanceof Error ? err.message : err);
        // No key that works, or every limit used up: nothing more for this user today. The next one may have keys of
        // their own.
        if (status === 503 || status === 429) {
          summary.stopped = err instanceof Error ? err.message : String(err);
          break;
        }
        if (status === 400) break; // this user has no resume
      }
    }
  }
  return summary;
}

/** "Asha Rao - Stripe.pdf", reduced to characters every browser and OS accepts in a download name. */
export function pdfFileName(name: string, company: string): string {
  const clean = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/[^\w\s.-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  return (clean(name) || 'Resume') + (company ? ' - ' + clean(company) : '') + '.pdf';
}
