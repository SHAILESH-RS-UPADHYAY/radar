// ============================
// RADAR — Match pipeline
// ============================
// Scores active jobs against a user's profile and puts strong matches straight into the
// Vault (match_scores.status = 'saved', auto_saved = true). A job the user dismissed or
// removed from the Vault is never re-added: only rows still in status 'new' are promoted.
// Everything at or above your bar goes in, GHOST MODE and MANUAL OVERRIDE alike (syncVault).

import { abroadPlace, MAYBE_NOTE } from '@/lib/discovery/filters';
import { homeCountry } from '@/lib/discovery/home';
import { alertOwnership } from '@/lib/integrations/alert-owner';
import type { SupabaseClient } from '@supabase/supabase-js';
import { calibrate, embedText, parseEmbedding, resumeShift, similarityAll, toVectorLiteral } from '@/lib/ai/embeddings';
import { computeMatchScore, tooSeniorFor, type MatchInput } from '@/lib/ai/matcher';
import { withAccount } from '@/lib/ai/route';
import { TailorError } from '@/lib/ai/tailor';
import { overMaxStored } from '@/lib/experience';
import { maxYears } from '@/lib/discovery/max-years';
import { extractSkills, mapLimit } from '@/lib/scraper/utils';
import { appliedTo, loadApplied, type Applied } from '@/lib/apply/applied';
import { splitList } from '@/lib/resume/profile';
import { gateForVault } from './verify';
import { gateJob } from '@/lib/vault/posting-guard';
import type { ScanEvent } from '@/lib/autopilot/scan-events';
import { ALERT_PROVIDERS } from '@/types';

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

/** An open job as scoring reads it. */
export interface PoolJob extends ScoringJob {
  id: string;
  external_id: string;
  employer: string | null;
  company_id: string;
  companies: { category: string; name: string; ats_provider: string | null };
}

const JOB_COLUMNS =
  'id, external_id, title, skills, experience_required, location, work_type, posted_at, employer, company_id, companies!inner(category, name, ats_provider)';
// Four slices of the id space, read side by side. Each reads on from its last id: an OFFSET page re-reads every row
// before it, and the 41st page of 1,000 walked 85,477 buffers in 3.3 s (2026-12-13), so a scan hit the 8 s limit.
const ID_SLICES = ['00000000', '40000000', '80000000', 'c0000000', null].map(
  (h) => h && h + '-0000-0000-0000-000000000000',
);

/**
 * Every open job, read once (1,000 rows a request, PostgREST's cap). A cron run reads it once for all users.
 * ponytail: the whole list in memory, about 300 bytes a job; past ~100k open jobs, score inside Postgres instead.
 */
export async function loadOpenJobs(supabase: SupabaseClient): Promise<PoolJob[]> {
  const ranges = ID_SLICES.slice(0, -1).map((from, i) => [from!, ID_SLICES[i + 1]] as const);
  const slices = await mapLimit(ranges, 4, async ([from, to]) => {
    const out: PoolJob[] = [];
    for (let last: string | null = null; ;) {
      let query = supabase.from('jobs').select(JOB_COLUMNS).eq('is_active', true).gte('id', from);
      if (to) query = query.lt('id', to);
      if (last) query = query.gt('id', last);
      const { data, error } = await query.order('id').limit(1000);
      if (error) throw new MatchError('Loading jobs failed: ' + error.message, 500);
      const rows = (data || []) as unknown as PoolJob[];
      out.push(...rows);
      if (rows.length < 1000) return out;
      last = rows[rows.length - 1].id;
    }
  });
  return slices.flat();
}

/** How a scan marks a score taken from same-title jobs because the job has no vector yet. */
const ESTIMATE = 'Early estimate from open jobs with the same title';

/** A match as the Vault sync reads it. */
export interface VaultRow {
  id: string;
  job_id: string;
  status: string;
  auto_saved: boolean;
  score: number;
  reasoning: string | null;
  notes?: string | null;
  jobs: {
    title: string;
    employer: string | null;
    experience_required: string | null;
    location?: string | null;
    work_type?: string | null;
    companies: { name: string };
  };
}

const repeats = (applied: readonly Applied[], r: Pick<VaultRow, 'jobs'>) =>
  !!appliedTo(applied, r.jobs.employer || r.jobs.companies.name, r.jobs.title);

/**
 * The Vault for a bar. In: every new match at or above it, GHOST MODE and MANUAL OVERRIDE alike, except roles that ask
 * clearly more years than you have, or more than Preferences allow (`max`, null: any), early estimates, and roles you
 * already applied to (any listing, Gmail included, see appliedTo). Out: what RADAR saved that is now under the bar, too
 * senior, or applied to. What you saved yourself is never in `rows` here. Pure.
 */
export function vaultMoves(
  rows: VaultRow[],
  bar: number,
  years: number,
  applied: readonly Applied[],
  max: number | null = null,
  home = 'india',
) {
  const senior = ({ jobs: j }: VaultRow) =>
    tooSeniorFor(j.experience_required, years, j.title) || !!overMaxStored(j.title, j.experience_required, max);
  // A job abroad (MAYBE) is yours to decide: never saved for GHOST. ponytail: one with a visa offer stays out too;
  // the offer is read from the JD, which this read does not load.
  const abroad = (r: VaultRow) =>
    !!r.notes?.startsWith(MAYBE_NOTE) || !!abroadPlace(r.jobs.location ?? null, r.jobs.work_type ?? null, home);
  return {
    add: rows.filter(
      (r) =>
        r.status === 'new' &&
        r.score >= bar &&
        !senior(r) &&
        !abroad(r) &&
        !(r.reasoning || '').includes(ESTIMATE) &&
        !repeats(applied, r),
    ),
    drop: rows
      .filter(
        (r) => r.status === 'saved' && r.auto_saved && (r.score < bar || senior(r) || abroad(r) || repeats(applied, r)),
      )
      .map((r) => r.id),
  };
}

/**
 * Puts the Vault in line with your bar at once (see vaultMoves). Runs after every scan, and from Settings whenever the
 * bar or the auto-vault switch changes, so moving the slider moves the jobs. `gate` (scans) opens the apply links of
 * board jobs first. With auto-vault off nothing moves.
 */
export async function syncVault(
  supabase: SupabaseClient,
  userId: string,
  profile: {
    vault_min_score: number | null;
    auto_vault: boolean | null;
    is_fresher: boolean | null;
    experience_years: number | null;
  },
  {
    gate = false,
    report = () => {},
    applied,
  }: {
    gate?: boolean;
    report?: (e: ScanEvent) => void;
    /** Your applications, when the caller (a scan) has read them already. */
    applied?: readonly Applied[];
  } = {},
): Promise<{ added: number; removed: number }> {
  if (profile.auto_vault === false) return { added: 0, removed: 0 };
  const bar = profile.vault_min_score ?? 80;
  const years = profile.is_fresher ? 0 : (profile.experience_years ?? 0);
  const rows: VaultRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('match_scores')
      .select(
        'id, job_id, status, auto_saved, score, reasoning, notes, jobs!inner(title, employer, experience_required, location, work_type, companies!inner(name))',
      )
      .eq('user_id', userId)
      .eq('jobs.is_active', true)
      .or(`and(status.eq.new,score.gte.${bar}),and(status.eq.saved,auto_saved.is.true)`)
      .order('id')
      .range(from, from + 999);
    if (error) throw new MatchError('Reading the Vault failed: ' + error.message, 500);
    rows.push(...((data || []) as unknown as VaultRow[]));
    if (!data || data.length < 1000) break;
  }
  // A role you already applied to, here or on another site (Gmail), rejected or not, stays out.
  const apps =
    applied ??
    (await loadApplied(supabase, userId).catch((e: Error) => {
      throw new MatchError(e.message, 500);
    }));
  const { max } = await maxYears(supabase, userId);
  const { add, drop } = vaultMoves(rows, bar, years, apps, max, await homeCountry(supabase, userId));
  const open = gate
    ? await gateForVault(
        supabase,
        add.map((r) => r.job_id),
      )
    : null;
  const ids = add.filter((r) => !open || open.has(r.job_id)).map((r) => r.id);
  report({
    stage: 'gate',
    strong: rows.filter((r) => r.status === 'new').length,
    waiting: add.length,
    closed: add.length - ids.length,
  });
  const now = new Date().toISOString();
  const move = async (list: string[], from: string, to: { status: string; auto_saved: boolean }) => {
    let moved = 0;
    for (let i = 0; i < list.length; i += 200) {
      const { data, error } = await supabase
        .from('match_scores')
        .update({ ...to, status_changed_at: now })
        .eq('user_id', userId)
        .eq('status', from)
        .in('id', list.slice(i, i + 200))
        .select('id');
      if (error) throw new MatchError('Updating the Vault failed: ' + error.message, 500);
      moved += data?.length || 0;
    }
    return moved;
  };
  return {
    removed: await move(drop, 'saved', { status: 'new', auto_saved: false }),
    added: await move(ids, 'new', { status: 'saved', auto_saved: true }),
  };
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
  const mid = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const median = new Map([...byTitle].map(([k, xs]) => [k, mid(xs)]));
  // No job has its title: the words of the title stand in. Each word carries the median of the jobs whose titles
  // hold it, and the title gets the mean of its words. A word only one job has says too little to count.
  const byWord = new Map<string, number[]>();
  for (const [k, xs] of byTitle)
    for (const w of new Set(titleWords(k))) {
      const list = byWord.get(w);
      if (list) list.push(...xs);
      else byWord.set(w, [...xs]);
    }
  const word = new Map([...byWord].filter(([, xs]) => xs.length > 1).map(([w, xs]) => [w, mid(xs)]));
  return (title: string) => {
    const key = titleKey(title);
    const own = median.get(key);
    if (own !== undefined) return own;
    const known = [...new Set(titleWords(key))].map((w) => word.get(w)).filter((x): x is number => x !== undefined);
    return known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined;
  };
}

/** The words of a title key that say what the job is: two letters or more, without the small words. Pure. */
const SMALL = new Set(['and', 'or', 'of', 'the', 'for', 'in', 'at', 'to', 'with', 'on', 'remote', 'hybrid', 'onsite']);
const titleWords = (key: string) => key.split(' ').filter((w) => w.length > 1 && !SMALL.has(w));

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
 * Everything computeMatchScore needs for one user and job at a given similarity (null: keyword matching).
 * Shared by scans and OVERCLOCK projections, so a projection is scored exactly like a scan.
 */
export function matchInput(
  profile: ScoringProfile,
  job: ScoringJob,
  similarity: number | null,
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
  /** Settles when a Gmail read running alongside the scan is done: it may add applications you sent elsewhere. */
  inboxRead?: Promise<unknown>,
): Promise<UserMatchSummary> {
  const { data: profile, error: profileErr } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (profileErr || !profile) throw new MatchError('Profile not found. Complete onboarding first.', 404);
  // Your applications (sent by RADAR, found in Gmail, rejected ones too), read while the vector and scores are worked
  // out, after the inbox read when one runs.
  const applications = Promise.resolve(inboxRead).then(() => loadApplied(supabase, userId));
  applications.catch(() => {}); // awaited below; this only keeps an early failure from going unhandled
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
    // On your own Gemini key. Without one the jobs are matched by keywords; a key that cannot answer now fails the scan
    // with its reason, because scoring every job another way for a while would move them all in and out of the Vault.
    embedding = await withAccount(supabase, userId, () => embedText(source)).catch((err) => {
      if (err instanceof TailorError && err.code === 'no_key') return null;
      throw err;
    });
    if (embedding)
      await supabase
        .from('user_profiles')
        .update({ resume_embedding_v2: toVectorLiteral(embedding) })
        .eq('id', userId);
  }
  const keywords = !embedding;
  report({ stage: 'vector', cached, dims: embedding?.length ?? 0, keywords });

  const empty = { userId, total: 0, vaulted: 0, sections: { dream: 0, recommended: 0, startup: 0 } };
  // Every open job is scored, in memory: its similarity to the resume (one call), then the full formula. Before
  // 2026-12-02 only the 400 closest by vector were, plus "your cities" and "your alerts" queries that PostgREST cut
  // at 1,000 rows of 4,711 and 4,275, so which local jobs got a score was down to chance.
  const [sims, jobsOpen, { data: dreamRows }, owns] = await Promise.all([
    embedding ? similarityAll(embedding) : new Map<string, number>(),
    pool ?? loadOpenJobs(supabase),
    supabase.from('user_dream_companies').select('company_id').eq('user_id', userId),
    alertOwnership(supabase, userId),
  ]);
  if (!keywords && sims.size === 0) return { ...empty, message: 'No jobs indexed yet. Run a scrape first.' };
  const dreamIds = new Set((dreamRows || []).map((d: { company_id: string }) => d.company_id));
  const shift = resumeShift(sims.values());

  const closest = [...sims.values()].sort((a, b) => b - a);
  const sample = closest.slice(0, SCOPE_SAMPLE);
  report({
    stage: 'search',
    candidates: keywords ? jobsOpen.length : sims.size,
    min: closest[closest.length - 1] ?? 0,
    max: closest[0] ?? 0,
    sims: sample.map((x) => Math.round(calibrate(x, shift) * 1000) / 1000),
  });

  // A dream-company job with no vector yet still shows, at the similarity of the 400th closest job.
  const floorSim = closest[Math.min(closest.length, 400) - 1];
  const twinSim = titleTwins(jobsOpen, sims);
  const bar = profile.vault_min_score ?? 80;
  const userSkills = profileSkills(profile);
  const now = new Date().toISOString();
  // Every job with a score is kept as a match, however low: Discovery lists them all, best first (no cap, the owner's
  // rule of 2026-12-13). Until then only a scan's best 1,000 new ones were, plus what you already saw.
  const scored = jobsOpen.flatMap((job) => {
    const provider = job.companies?.ats_provider || '';
    const fromAlert = ALERTS.has(provider);
    // Alert emails belong to the inbox they came from: another account's are not yours to be shown.
    if (fromAlert && !owns(job.external_id)) return [];
    const dream = dreamIds.has(job.company_id);
    // No vector yet: the free embedding quota runs days behind after a big intake (14,358 open jobs waited on
    // 2026-12-07, half the fitting GHOST MODE ones). Estimated from jobs with the same title, the job shows now and
    // gets its own vector when the embed cron reaches it (newest first). An estimate never reaches the Vault.
    const own = sims.get(job.id);
    const sim = own ?? twinSim(job.title) ?? (dream ? floorSim : undefined);
    if (sim === undefined && !keywords) return []; // no vector and no job with its title: nothing to compare it by
    const estimated = own === undefined && !keywords;
    // By keywords alone, a job that lists no skills has too little to go by for the Vault.
    const thin = keywords && !job.skills?.length;
    const result = computeMatchScore(
      matchInput(profile, job, sim === undefined ? null : calibrate(sim, shift), {
        isDreamCompany: dream,
        companyCategory: job.companies?.category || '',
        userSkills,
      }),
    );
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
            : estimated || thin
              ? Math.min(result.score, bar - 1)
              : result.score,
          reasoning: [blocked, estimated && ESTIMATE, result.reasoning].filter(Boolean).join(' · '),
          matching_skills: result.matchingSkills,
          missing_skills: result.missingSkills,
          section: result.section,
          computed_at: now,
        },
      },
    ];
  });
  if (scored.length === 0) return { ...empty, message: 'No active jobs found.' };
  const jobs = scored.map((x) => x.job);
  const rows = scored.map((x) => x.row);
  report({ stage: 'load', jobs: scored.length, dream: scored.filter((x) => dreamIds.has(x.job.company_id)).length });

  // The employer, not the board: an Indeed alert's job is Emerson's, not "Indeed Email Alerts"'.
  const nameOf = new Map(
    jobs.map((j) => [j.id, j.employer || (Array.isArray(j.companies) ? j.companies[0] : j.companies)?.name || '']),
  );
  const titleOf = new Map(jobs.map((j) => [j.id, j.title]));
  // Roles you applied to already, here or on another site, rejected or not: held out of every list, never sent twice.
  const applied = await applications.catch((e: Error) => {
    throw new MatchError(e.message, 500);
  });
  const heldBy = new Map<string, Applied>();
  // The jobs you applied to are your applications, not repeats of them: only other listings count as held back.
  const own = new Set(applied.map((a) => a.job_id));
  for (const r of rows) {
    if (own.has(r.job_id)) continue;
    const a = appliedTo(applied, nameOf.get(r.job_id) || '', titleOf.get(r.job_id) || '');
    if (a) heldBy.set(r.job_id, a);
  }
  const open = rows.filter((r) => !heldBy.has(r.job_id));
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
    top: [...open]
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((r) => ({ company: nameOf.get(r.job_id) || '', title: titleOf.get(r.job_id) || '', score: r.score })),
  });
  report({
    stage: 'applied',
    apps: applied.length,
    gmail: applied.filter((a) => a.gmail).length,
    rejected: applied.filter((a) => a.stage === 'rejected').length,
    held: heldBy.size,
    roles: rows
      .filter((r) => heldBy.has(r.job_id))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((r) => {
        const a = heldBy.get(r.job_id)!;
        return {
          company: nameOf.get(r.job_id) || '',
          title: titleOf.get(r.job_id) || '',
          score: r.score,
          appliedAt: a.applied_at ?? null,
          gmail: !!a.gmail,
          stage: a.stage ?? null,
        };
      }),
  });

  // status / auto_saved / first_seen_at are not in the payload, so existing Vault state survives. Four batches at a
  // time: one after another, 16,000 rows took most of the 60 s a scan had (2026-12-08).
  const batches = Array.from({ length: Math.ceil(rows.length / 500) }, (_, i) => rows.slice(i * 500, i * 500 + 500));
  await mapLimit(batches, 4, async (batch) => {
    const { error } = await supabase.from('match_scores').upsert(batch, { onConflict: 'user_id,job_id' });
    if (error) throw new MatchError('Failed to save matches: ' + error.message, 500);
  });

  // Board jobs have their apply link opened before they enter: a closed one never reaches the Vault.
  const { added: vaulted } = await syncVault(supabase, userId, profile, { gate: true, report, applied });

  report({ stage: 'vault', vaulted });
  await supabase.from('user_profiles').update({ last_matched_at: now }).eq('id', userId);

  console.log(
    '[MATCH]',
    userId,
    rows.length,
    'scored;',
    vaulted,
    'new in vault; similarity',
    closest[closest.length - 1]?.toFixed(3),
    '-',
    closest[0]?.toFixed(3),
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
