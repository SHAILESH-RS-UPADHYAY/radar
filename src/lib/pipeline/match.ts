// ============================
// RADAR — Match pipeline
// ============================
// Scores active jobs against a user's profile and puts strong matches straight into the
// Vault (match_scores.status = 'saved', auto_saved = true). A job the user dismissed or
// removed from the Vault is never re-added: only rows still in status 'new' are promoted.
// A company holds at most PER_COMPANY of your roles, applications included.

import { alertOwnership } from '@/lib/integrations/alert-owner';
import type { SupabaseClient } from '@supabase/supabase-js';
import { calibrate, embedText, parseEmbedding, resumeShift, similarityAll, toVectorLiteral } from '@/lib/ai/embeddings';
import { computeMatchScore, type MatchInput } from '@/lib/ai/matcher';
import { extractSkills, jobKey, mapLimit } from '@/lib/scraper/utils';
import { splitList } from '@/lib/resume/profile';
import { gateForVault } from './verify';
import { gateJob } from '@/lib/vault/posting-guard';
import type { ScanEvent } from '@/lib/autopilot/scan-events';
import { ALERT_PROVIDERS, PER_COMPANY, isOpenApplication } from '@/types';

const ALERTS = new Set<string>(ALERT_PROVIDERS);

/** How many of the closest jobs the SCAN://LIVE console plots. */
const SCOPE_SAMPLE = 160;

/** Where a gated job's score is capped: below OVERCLOCK's range, so it is never tailored or vaulted. */
export const GATED_SCORE = 30;

export interface UserMatchSummary {
  userId: string;
  total: number;
  vaulted: number;
  sections: { dream: number; recommended: number; startup: number };
  message?: string;
}

/**
 * How many of a scan's best-scoring jobs are kept as matches. Discovery shows 300 after each company is held to its
 * share, so this leaves room for the cap; the rest of the open jobs are scored in memory and dropped.
 */
const KEEP = Number(process.env.RADAR_MATCH_KEEP || 1000);

/** An open job as scoring reads it. */
export interface PoolJob extends ScoringJob {
  id: string;
  external_id: string;
  employer: string | null;
  company_id: string;
  companies: { category: string; name: string; ats_provider: string | null };
}

/**
 * Every open job, read once (1,000 rows a request, PostgREST's cap). A cron run reads it once for all users.
 * ponytail: the whole list in memory, about 300 bytes a job; past ~100k open jobs, score inside Postgres instead.
 */
export async function loadOpenJobs(supabase: SupabaseClient): Promise<PoolJob[]> {
  const { count, error } = await supabase
    .from('jobs')
    .select('id', { count: 'exact', head: true })
    .eq('is_active', true);
  if (error) throw new MatchError('Counting open jobs failed: ' + error.message, 500);
  const pages = Array.from({ length: Math.ceil((count || 0) / 1000) }, (_, i) => i * 1000);
  const rows = await mapLimit(pages, 4, async (from) => {
    const { data, error: e } = await supabase
      .from('jobs')
      .select(
        'id, external_id, title, skills, experience_required, location, work_type, posted_at, employer, company_id, companies!inner(category, name, ats_provider)',
      )
      .eq('is_active', true)
      .order('id')
      .range(from, from + 999);
    if (e) throw new MatchError('Loading jobs failed: ' + e.message, 500);
    return (data || []) as unknown as PoolJob[];
  });
  // A job that opened or closed between two pages can show twice or not at all; twice is dropped here.
  return [...new Map(rows.flat().map((j) => [j.id, j])).values()];
}

/**
 * Which strong matches RADAR may auto-save: best first, while the company holds fewer than `cap` of your roles,
 * counting what `held` already has there (Vault roles plus applications). Pure.
 */
export function pickForVault(
  candidates: { id: string; company: string; score: number }[],
  held: Map<string, number>,
  cap = PER_COMPANY,
): string[] {
  const used = new Map(held);
  const out: string[] = [];
  for (const c of [...candidates].sort((a, b) => b.score - a.score)) {
    const n = used.get(c.company) || 0;
    if (n >= cap) continue;
    used.set(c.company, n + 1);
    out.push(c.id);
  }
  return out;
}

/** A title as many employers write it: what comes before " - ", " | " or " (" (team, place, level). Pure. */
export const titleKey = (title: string) =>
  title
    .toLowerCase()
    .split(/ [-–|] | \(/)[0]
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();

/**
 * The median similarity of the open jobs that share a title, for a job still waiting for its own vector: jobs with
 * the same title sit close together. Undefined when no job with that title has a vector yet. Pure.
 */
export function titleTwins(jobs: { id: string; title: string }[], sims: Map<string, number>) {
  const byTitle = new Map<string, number[]>();
  for (const j of jobs) {
    const s = sims.get(j.id);
    if (s === undefined) continue;
    const list = byTitle.get(titleKey(j.title));
    if (list) list.push(s);
    else byTitle.set(titleKey(j.title), [s]);
  }
  const median = new Map([...byTitle].map(([k, xs]) => [k, xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]]));
  return (title: string) => median.get(titleKey(title));
}

/** Roles per company in some rows. */
const countBy = (rows: { company: string }[], into = new Map<string, number>()) =>
  rows.reduce((m, r) => m.set(r.company, (m.get(r.company) || 0) + 1), into);

const companyKey = (employer: string | null | undefined, name: string | null | undefined) =>
  (employer || name || '').trim().toLowerCase();

/** The profile fields scoring reads. */
export interface ScoringProfile {
  skills: string[] | null;
  resume_text: string | null;
  current_role: string | null;
  location: string | null;
  is_fresher: boolean | null;
  experience_years: number | null;
}

/** The job fields scoring reads. */
export interface ScoringJob {
  title: string;
  skills: string[] | null;
  experience_required: string | null;
  location: string | null;
  work_type: string | null;
  posted_at?: string | null;
}

/** Skills the user confirmed win; until they add some, fall back to what the resume mentions. */
export const profileSkills = (p: ScoringProfile): string[] =>
  p.skills?.length ? p.skills : extractSkills(p.resume_text || '');

/**
 * Everything computeMatchScore needs for one user and job at a given similarity.
 * Shared by scans and OVERCLOCK projections, so a projection is scored exactly like a scan.
 */
export function matchInput(
  profile: ScoringProfile,
  job: ScoringJob,
  similarity: number,
  opts: { isDreamCompany: boolean; companyCategory: string; userSkills?: string[] },
): MatchInput {
  return {
    userSkills: opts.userSkills ?? profileSkills(profile),
    jobSkills: job.skills || [],
    vectorSimilarity: similarity,
    isDreamCompany: opts.isDreamCompany,
    companyCategory: opts.companyCategory,
    userIsFresher: profile.is_fresher ?? true,
    userExperienceYears: profile.experience_years ?? 0,
    jobExperience: job.experience_required,
    userCities: splitList(profile.location),
    jobLocation: job.location,
    jobWorkType: job.work_type,
    targetRoles: splitList(profile.current_role),
    jobTitle: job.title,
    postedAt: job.posted_at,
  };
}

export class MatchError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function matchUser(
  supabase: SupabaseClient,
  userId: string,
  /** Progress for the SCAN://LIVE console; the cron runs without it. */
  report: (e: ScanEvent) => void = () => {},
  /** The open jobs, when the caller already read them (a cron run scores every user against one read). */
  pool?: PoolJob[],
): Promise<UserMatchSummary> {
  const { data: profile, error: profileErr } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (profileErr || !profile) throw new MatchError('Profile not found. Complete onboarding first.', 404);
  report({
    stage: 'profile',
    skills: profileSkills(profile).length,
    roles: splitList(profile.current_role).length,
    cities: splitList(profile.location).length,
  });

  let embedding = parseEmbedding(profile.resume_embedding_v2);
  const cached = !!embedding;
  if (!embedding) {
    const source =
      (profile.resume_text as string) || [profile.skills, profile.location].flat().filter(Boolean).join(' ');
    if (!source.trim()) throw new MatchError('No resume uploaded. Upload your resume first.', 400);
    embedding = await embedText(source);
    await supabase
      .from('user_profiles')
      .update({ resume_embedding_v2: toVectorLiteral(embedding) })
      .eq('id', userId);
  }
  report({ stage: 'vector', cached, dims: embedding.length });

  const empty = { userId, total: 0, vaulted: 0, sections: { dream: 0, recommended: 0, startup: 0 } };
  // Every open job is scored, in memory: its similarity to the resume (one call), then the full formula. Before
  // 2026-12-02 only the 400 closest by vector were, plus "your cities" and "your alerts" queries that PostgREST cut
  // at 1,000 rows of 4,711 and 4,275, so which local jobs got a score was down to chance.
  const [sims, jobsOpen, { data: dreamRows }, owns] = await Promise.all([
    similarityAll(embedding),
    pool ?? loadOpenJobs(supabase),
    supabase.from('user_dream_companies').select('company_id').eq('user_id', userId),
    alertOwnership(supabase, userId),
  ]);
  if (sims.size === 0) return { ...empty, message: 'No jobs indexed yet. Run a scrape first.' };
  const dreamIds = new Set((dreamRows || []).map((d: { company_id: string }) => d.company_id));
  const shift = resumeShift(sims.values());

  const closest = [...sims.values()].sort((a, b) => b - a);
  const sample = closest.slice(0, SCOPE_SAMPLE);
  report({
    stage: 'search',
    candidates: sims.size,
    min: closest[closest.length - 1],
    max: closest[0],
    sims: sample.map((x) => Math.round(calibrate(x, shift) * 1000) / 1000),
  });

  // Every match you can still see (Discovery, the Vault) is scored again on each scan, so none keeps a stale score.
  const seen = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('match_scores')
      .select('job_id')
      .eq('user_id', userId)
      .in('status', ['new', 'saved'])
      .order('job_id')
      .range(from, from + 999);
    if (error) throw new MatchError('Reading your matches failed: ' + error.message, 500);
    for (const m of data || []) seen.add(m.job_id as string);
    if (!data || data.length < 1000) break;
  }

  // A dream-company job with no vector yet still shows, at the similarity of the 400th closest job.
  const floorSim = closest[Math.min(closest.length, 400) - 1];
  const twinSim = titleTwins(jobsOpen, sims);
  const bar = profile.vault_min_score ?? 80;
  const userSkills = profileSkills(profile);
  const now = new Date().toISOString();
  const tooSenior = new Set<string>();
  const always = new Set<string>();
  const scored = jobsOpen.flatMap((job) => {
    const provider = job.companies?.ats_provider || '';
    const fromAlert = ALERTS.has(provider);
    // Alert emails belong to the inbox they came from: another account's are not yours to be shown.
    if (fromAlert && !owns(job.external_id)) return [];
    const dream = dreamIds.has(job.company_id);
    // No vector yet: the free embedding quota runs days behind after a big intake (14,358 open jobs waited on
    // 2026-12-07, half the fitting GHOST MODE ones). Estimated from jobs with the same title, the job shows now and
    // goes first in the embedding queue (jobs_to_embed serves visible jobs first). An estimate never reaches the Vault.
    const own = sims.get(job.id);
    const sim = own ?? twinSim(job.title) ?? (dream ? floorSim : undefined);
    if (sim === undefined) return []; // no vector and no job with its title: nothing to compare it by
    const estimated = own === undefined;
    // Kept whatever they score: your dream companies, your own alerts, micro1's short posts (you asked for all
    // three), and what you already see.
    if (dream || fromAlert || provider === 'micro1' || seen.has(job.id)) always.add(job.id);
    const result = computeMatchScore(
      matchInput(profile, job, calibrate(sim, shift), {
        isDreamCompany: dream,
        companyCategory: job.companies?.category || '',
        userSkills,
      }),
    );
    if (result.tooSenior) tooSenior.add(job.id);
    // A deal-breaker or a language you do not speak caps the score below the Vault, whatever the vector says.
    // ponytail: checks title/employer/location only (descriptions are not loaded here); OVERCLOCK checks the full JD.
    const blocked = gateJob(job, profile.application_kit);
    return [
      {
        job,
        row: {
          user_id: userId,
          job_id: job.id,
          score: blocked
            ? Math.min(result.score, GATED_SCORE)
            : estimated
              ? Math.min(result.score, bar - 1)
              : result.score,
          reasoning: [blocked, estimated && 'Early estimate from open jobs with the same title', result.reasoning]
            .filter(Boolean)
            .join(' · '),
          matching_skills: result.matchingSkills,
          missing_skills: result.missingSkills,
          section: result.section,
          computed_at: now,
        },
      },
    ];
  });
  if (scored.length === 0) return { ...empty, message: 'No active jobs found.' };
  // What is kept anyway takes none of the KEEP places, so alert jobs no longer crowd out the ATS jobs RADAR applies to.
  const best = new Set(
    scored
      .filter((x) => !always.has(x.row.job_id))
      .sort((a, b) => b.row.score - a.row.score)
      .slice(0, KEEP)
      .map((x) => x.row.job_id),
  );
  const kept = scored.filter((x) => best.has(x.row.job_id) || always.has(x.row.job_id));
  const jobs = kept.map((x) => x.job);
  const rows = kept.map((x) => x.row);
  report({ stage: 'load', jobs: scored.length, dream: scored.filter((x) => dreamIds.has(x.job.company_id)).length });

  const scoreOf = new Map(rows.map((r) => [r.job_id, r.score]));
  const nameOf = new Map(
    jobs.map((j) => [j.id, (Array.isArray(j.companies) ? j.companies[0] : j.companies)?.name || '']),
  );
  const titleOf = new Map(jobs.map((j) => [j.id, j.title]));
  report({
    stage: 'score',
    scored: rows.length,
    bar,
    bands: [
      rows.filter((r) => r.score >= bar).length,
      rows.filter((r) => r.score >= 50 && r.score < bar).length,
      rows.filter((r) => r.score < 50).length,
    ],
    scores: [...rows]
      .sort((a, b) => b.score - a.score)
      .slice(0, SCOPE_SAMPLE)
      .map((r) => r.score),
    top: [...rows]
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((r) => ({ company: nameOf.get(r.job_id) || '', title: titleOf.get(r.job_id) || '', score: r.score })),
  });

  // status / auto_saved / first_seen_at are not in the payload, so existing Vault state survives.
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase
      .from('match_scores')
      .upsert(rows.slice(i, i + 500), { onConflict: 'user_id,job_id' });
    if (error) throw new MatchError('Failed to save matches: ' + error.message, 500);
  }

  let vaulted = 0;
  if (profile.auto_vault !== false) {
    const minScore = profile.vault_min_score ?? 80;
    // The other direction: a match RADAR put in the Vault whose score has since fallen under your bar (a rescan,
    // a raised bar) goes back to Discovery. What you saved yourself stays where you put it.
    const { error: demoteErr } = await supabase
      .from('match_scores')
      .update({ status: 'new', auto_saved: false, status_changed_at: now })
      .eq('user_id', userId)
      .eq('status', 'saved')
      .eq('auto_saved', true)
      .lt('score', minScore);
    if (demoteErr) throw new MatchError('Failed to tidy the Vault: ' + demoteErr.message, 500);

    // What is in the Vault and C2 · OPS now, by company: the per-company cap and "already applied there".
    const companyOfJob = new Map(
      jobs.map((j) => [
        j.id,
        companyKey(j.employer, (Array.isArray(j.companies) ? j.companies[0] : j.companies)?.name),
      ]),
    );
    const held: {
      id: string;
      job_id: string;
      status: string;
      auto_saved: boolean;
      score: number;
      company: string;
      title: string;
      stage: string | null;
    }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('match_scores')
        .select('id, job_id, status, stage, auto_saved, score, jobs!inner(title, employer, companies!inner(name))')
        .eq('user_id', userId)
        .in('status', ['saved', 'applied'])
        .range(from, from + 999);
      if (error) throw new MatchError('Reading the Vault failed: ' + error.message, 500);
      for (const r of (data || []) as unknown as {
        id: string;
        job_id: string;
        status: string;
        auto_saved: boolean;
        score: number;
        stage: string | null;
        jobs: { title: string; employer: string | null; companies: { name: string } };
      }[])
        held.push({ ...r, company: companyKey(r.jobs.employer, r.jobs.companies.name), title: r.jobs.title });
      if ((data || []).length < 1000) break;
    }
    // Auto-saved jobs that no longer belong: too senior for you, or past the company's cap once your applications
    // and your own saves are counted (the best ones stay). What you saved yourself is never moved.
    const stillOpen = (h: (typeof held)[number]) => h.status === 'applied' && isOpenApplication(h.stage);
    const fixed = countBy(held.filter((h) => stillOpen(h) || (h.status === 'saved' && !h.auto_saved)));
    const keep = new Set(
      pickForVault(
        held.filter((h) => h.status === 'saved' && h.auto_saved && !tooSenior.has(h.job_id)),
        fixed,
      ),
    );
    const extra = held.filter((h) => h.status === 'saved' && h.auto_saved && !keep.has(h.id)).map((h) => h.id);
    for (let i = 0; i < extra.length; i += 200) {
      const { error } = await supabase
        .from('match_scores')
        .update({ status: 'new', auto_saved: false, status_changed_at: now })
        .in('id', extra.slice(i, i + 200));
      if (error) throw new MatchError('Failed to tidy the Vault: ' + error.message, 500);
    }
    const taken = countBy(
      held.filter((h) => stillOpen(h) || (h.status === 'saved' && (!h.auto_saved || keep.has(h.id)))),
    );
    // A role that asks for clearly more years than you have stays in Discovery, however well it reads.
    const strong = rows.filter((r) => r.score >= minScore && !tooSenior.has(r.job_id)).map((r) => r.job_id);
    // Only jobs still waiting in Discovery, and only postings that are not known to be closed:
    // board jobs have their apply link opened first, and a closed one never reaches the Vault.
    const waiting: string[] = [];
    for (let i = 0; i < strong.length; i += 200) {
      const { data } = await supabase
        .from('match_scores')
        .select('job_id')
        .eq('user_id', userId)
        .eq('status', 'new')
        .in('job_id', strong.slice(i, i + 200));
      waiting.push(...(data || []).map((r) => r.job_id as string));
    }
    // A role you already applied to, listed again by another source (the company's feed and an alert), stays out.
    const appliedRoles = new Set(held.filter((h) => h.status === 'applied').map((h) => jobKey(h.company, h.title)));
    const open = await gateForVault(supabase, waiting);
    const qualifying = pickForVault(
      waiting
        .filter((id) => open.has(id) && !appliedRoles.has(jobKey(companyOfJob.get(id) || '', titleOf.get(id) || '')))
        .map((id) => ({ id, company: companyOfJob.get(id) || '', score: scoreOf.get(id) || 0 })),
      taken,
    );
    report({
      stage: 'gate',
      strong: strong.length,
      waiting: waiting.length,
      closed: waiting.length - qualifying.length,
    });
    for (let i = 0; i < qualifying.length; i += 200) {
      const { data, error } = await supabase
        .from('match_scores')
        .update({ status: 'saved', auto_saved: true, status_changed_at: now })
        .eq('user_id', userId)
        .eq('status', 'new')
        .in('job_id', qualifying.slice(i, i + 200))
        .select('id');
      if (error) console.error('[MATCH] auto-vault failed:', error.message);
      vaulted += data?.length || 0;
    }
  }

  report({ stage: 'vault', vaulted });
  await supabase.from('user_profiles').update({ last_matched_at: now }).eq('id', userId);

  console.log(
    '[MATCH]',
    userId,
    rows.length,
    'kept of',
    scored.length,
    'scored;',
    vaulted,
    'new in vault; similarity',
    closest[closest.length - 1].toFixed(3),
    '-',
    closest[0].toFixed(3),
    'shift',
    shift.toFixed(3),
  );

  return {
    userId,
    total: rows.length,
    vaulted,
    sections: {
      dream: rows.filter((r) => r.section === 'dream').length,
      recommended: rows.filter((r) => r.section === 'recommended').length,
      startup: rows.filter((r) => r.section === 'startup').length,
    },
  };
}

export async function matchAllUsers(supabase: SupabaseClient, deadline: number): Promise<UserMatchSummary[]> {
  const { data: users, error } = await supabase
    .from('user_profiles')
    .select('id')
    .or('resume_text.not.is.null,resume_embedding_v2.not.is.null')
    .order('last_matched_at', { ascending: true, nullsFirst: true });
  if (error) throw new Error('Loading users failed: ' + error.message);

  const out: UserMatchSummary[] = [];
  if (!users?.length) return out;
  const pool = await loadOpenJobs(supabase);
  for (const u of users) {
    if (Date.now() > deadline - 15_000) break;
    try {
      out.push(await matchUser(supabase, u.id, undefined, pool));
    } catch (err) {
      console.error('[MATCH]', u.id, 'failed:', err instanceof Error ? err.message : err);
    }
  }
  return out;
}
