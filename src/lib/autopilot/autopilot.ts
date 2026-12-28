// ============================
// RADAR — ZERO-DAY: today's queue of applications
// ============================
// Built on demand, once a day (the /autopilot page asks for it when it opens): your best open matches in your exact
// cities that a form can be filled for without an account, ranked, so many a day from each pile: the Vault (at or
// above your bar) and OVERCLOCK (near misses from 50, each given a tailored resume just before its turn). Each job's
// answers are drafted when its turn comes (POST /api/apply/prepare, the same path as ↯ HACK), so nothing waits on a
// nightly job the 300 s limit could not finish.
// The extension fills each form, runs the pre-flight checks and, unless DRY RUN is on, presses the form's own Submit.

import type { SupabaseClient } from '@supabase/supabase-js';
import { homeOf, inStrictCity, placeFit } from '@/lib/geo/city-companies';
import { tooSeniorFor } from '@/lib/ai/matcher';
import { overMaxStored } from '@/lib/experience';
import { maxYears } from '@/lib/discovery/max-years';
import { applicationFormUrl, atsFromUrl } from '@/lib/apply/form';
import { countryName } from '@/lib/apply/home';
import { jobKey } from '@/lib/scraper/utils';
import { splitList } from '@/lib/resume/profile';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { ALERT_PROVIDERS, BOARD_PROVIDERS, PER_COMPANY, isOpenApplication } from '@/types';
import { applyLane, postingKeys } from '@/lib/apply/lane';
import { appliedTo, MAIL_JOB_URL, type Applied } from '@/lib/apply/applied';

/**
 * Consents you can pre-approve, one class at a time. 'other' is any further consent box ("I agree", "I acknowledge");
 * an arbitration agreement always stays yours.
 */
export const CONSENTS = ['privacy', 'accurate', 'talent_pool', 'other'] as const;
export type Consent = (typeof CONSENTS)[number];

export interface AutopilotSettings {
  /** The extension's daily alarm opens /autopilot and starts the run. */
  enabled: boolean;
  /** Empty = the cities in your profile. */
  cities: string[];
  remote: boolean;
  /** Postings that name only the country ("India"). */
  countryOnly: boolean;
  /** Applications a day from the Vault: GHOST MODE matches at or above your bar. */
  vault: number;
  /** Applications a day from OVERCLOCK: near misses (50 up to your bar), each tailored just before its turn. */
  overclock: number;
  /** Form tabs at once. */
  concurrency: number;
  /** 'HH:MM', your local time. */
  schedule: string;
  /** Fill and check everything, never press Submit. */
  dryRun: boolean;
  /** Applications to one company per day. */
  perCompany: number;
  consents: Consent[];
}

export const DEFAULT_AUTOPILOT: AutopilotSettings = {
  enabled: false,
  cities: [],
  remote: false,
  countryOnly: false,
  vault: 10,
  overclock: 10,
  concurrency: 2,
  schedule: '10:00',
  dryRun: false,
  perCompany: 2,
  consents: [],
};

const clamp = (n: unknown, lo: number, hi: number, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;

/** Settings from storage or a request: every field checked, anything unknown dropped. Pure. */
export function cleanAutopilot(raw: unknown): AutopilotSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_AUTOPILOT;
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  return {
    enabled: bool(r.enabled, d.enabled),
    cities: Array.isArray(r.cities)
      ? [...new Set(r.cities.filter((c): c is string => typeof c === 'string').map((c) => c.trim().slice(0, 60)))]
          .filter(Boolean)
          .slice(0, 10)
      : d.cities,
    remote: bool(r.remote, d.remote),
    countryOnly: bool(r.countryOnly, d.countryOnly),
    vault: clamp(r.vault, 0, 50, d.vault),
    overclock: clamp(r.overclock, 0, 50, d.overclock),
    concurrency: clamp(r.concurrency, 1, 3, d.concurrency),
    schedule: typeof r.schedule === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.schedule) ? r.schedule : d.schedule,
    dryRun: bool(r.dryRun, d.dryRun),
    perCompany: clamp(r.perCompany, 1, 5, d.perCompany),
    consents: Array.isArray(r.consents) ? CONSENTS.filter((c) => (r.consents as unknown[]).includes(c)) : d.consents,
  };
}

/** Sites where applying needs an account and a password: never automated (they are left to you). */
export const ACCOUNT_WALL = new Set(['workday', 'amazon']);
/** Sources with no form RADAR may fill: LinkedIn and Indeed forbid it, a forum post has none. ↯ HACK opens them for you. */
// iimjobs and Shine apply with your account there; micro1 and OpenTrain apply inside their own signed-in apps, with an AI interview: always yours.
export const NO_FORM = new Set([
  'indeed_email',
  'linkedin_email',
  'wttj_email',
  'opentrain_email',
  'iimjobs_email',
  'shine_email',
  'naukri_email',
  'wellfound_email',
  'instahyre_email',
  'trueup_email',
  'micro1',
  'hackernews',
]);

export interface QueueCandidate {
  matchId: string;
  jobId: string;
  score: number;
  status: string;
  title: string;
  company: string;
  location: string | null;
  workType: string | null;
  experience: string | null;
  provider: string | null;
  postedAt: string | null;
  isActive: boolean;
  /** postingKey of each link to this job (board, form, employer posting): one posting reached two ways is one job. */
  postings?: string[];
}

export interface PickOptions {
  settings: AutopilotSettings;
  /** The cities to use (settings.cities, else the profile's). */
  cities: string[];
  /** The country you live in (homeOf); India when it is not known. */
  home?: string;
  bar: number;
  years: number;
  /** Preferences > Max experience required; null: any. */
  maxYears: number | null;
  /**
   * Everything ever applied to, Gmail finds and rejections included: a role is never applied to twice (HappyRobot, Oct
   * and Dec 2026; Emerson, applied on Indeed yet still in the Vault, Dec 2026). See appliedTo.
   */
  applied: Applied[];
  /** Applications per company (lowercase name), all time: at PER_COMPANY a company is done. */
  appliedPerCompany: Map<string, number>;
  /** postingKey of every posting ever applied to. */
  appliedPostings?: Set<string>;
  /** How many to pick from each pile. */
  limits: Record<Pile, number>;
}

const companyOf = (c: { company: string }) => c.company.trim().toLowerCase();

export type Pile = 'vault' | 'overclock';
/** The pile a match is taken from: the Vault's at or above your bar, OVERCLOCK's under it. */
export const pileOf = (score: number, bar: number): Pile => (score >= bar ? 'vault' : 'overclock');

/** Queue rows that hold one of today's slots: picked, and not parked, skipped or failed. */
const HOLDS = new Set(['queued', 'prepared', 'filling', 'ready', 'submitting', 'submitted']);

/** A pile's slots today, in fill order: jobs sent, jobs ready to go, near misses still to tailor, then slots no job fills yet. */
export function loadOf(
  rows: { status: string; tailored_id: string | null; match_scores: { score: number } }[],
  bar: number,
  pile: Pile,
  qty: number,
) {
  const mine = rows.filter((r) => HOLDS.has(r.status) && pileOf(r.match_scores.score, bar) === pile);
  const submitted = mine.filter((r) => r.status === 'submitted').length;
  const untailored = mine.filter((r) => pile === 'overclock' && r.status === 'queued' && !r.tailored_id).length;
  const sent = Math.min(qty, submitted);
  const ready = Math.min(qty - sent, mine.length - submitted - untailored);
  const tailor = Math.min(qty - sent - ready, untailored);
  return { sent, ready, tailor, empty: qty - sent - ready - tailor };
}

/** Why a match is not for autopilot today, or null when it is. Pure. */
export function notEligible(c: QueueCandidate, o: Omit<PickOptions, 'limits'>): string | null {
  if (!c.isActive) return 'posting closed';
  if (c.status === 'applied' || c.status === 'dismissed') return 'already handled';
  if (!inStrictCity(o.cities, c.location, c.workType, o.settings, o.home)) return 'outside your cities';
  if (c.provider && ACCOUNT_WALL.has(c.provider)) return 'needs an account';
  if (c.provider && NO_FORM.has(c.provider)) return 'no form RADAR can fill';
  if (tooSeniorFor(c.experience, o.years, c.title)) return 'too senior';
  if (overMaxStored(c.title, c.experience, o.maxYears)) return 'over your max experience';
  // Internships and co-ops want students: someone already working (not a fresher) is past them.
  if (o.years > 0 && /\b(intern|internship|co-?op)\b/i.test(c.title)) return 'an internship';
  // Under your bar it is an OVERCLOCK near miss from 50 up: the run tailors your resume to it before its form opens.
  if (c.score < Math.min(o.bar, 50)) return 'below your bar';
  const pile = pileOf(c.score, o.bar);
  if (!o.settings[pile]) return `you take none a day from ${pile === 'vault' ? 'the Vault' : 'OVERCLOCK'}`;
  if (appliedTo(o.applied, c.company, c.title)) return 'already applied to this role';
  if (c.postings?.some((p) => o.appliedPostings?.has(p))) return 'already applied to this posting';
  if ((o.appliedPerCompany.get(companyOf(c)) || 0) >= PER_COMPANY) return `${PER_COMPANY} applications there already`;
  return null;
}

/**
 * Today's queue: eligible matches, best first, up to each pile's limit, one per company + title, at most `perCompany`
 * per company today, and never past PER_COMPANY applications at a company in all. Pure.
 */
export function pickQueue(candidates: QueueCandidate[], o: PickOptions): QueueCandidate[] {
  const ranked = candidates
    .filter((c) => !notEligible(c, o))
    .sort((a, b) => b.score - a.score || Date.parse(b.postedAt || '0') - Date.parse(a.postedAt || '0'));
  const seen = new Set<string>();
  const perCompany = new Map<string, number>();
  const picks: QueueCandidate[] = [];
  const taken: Record<Pile, number> = { vault: 0, overclock: 0 };
  for (const c of ranked) {
    const pile = pileOf(c.score, o.bar);
    const key = jobKey(c.company, c.title);
    const company = companyOf(c);
    const today = perCompany.get(company) || 0;
    if (taken[pile] >= o.limits[pile]) continue;
    if (seen.has(key) || c.postings?.some((p) => seen.has(p)) || today >= o.settings.perCompany) continue;
    if ((o.appliedPerCompany.get(company) || 0) + today >= PER_COMPANY) continue;
    seen.add(key);
    c.postings?.forEach((p) => seen.add(p));
    perCompany.set(company, (perCompany.get(company) || 0) + 1);
    taken[pile]++;
    picks.push(c);
    if (taken.vault >= o.limits.vault && taken.overclock >= o.limits.overclock) break;
  }
  return picks;
}

/** Supply per city for the HUD: eligible now, and of those posted in the last day / week. Pure. */
export function supplyByCity(candidates: QueueCandidate[], o: Omit<PickOptions, 'limits'>, now = Date.now()) {
  const out: Record<string, { open: number; today: number; week: number }> = {};
  for (const c of candidates) {
    if (notEligible(c, o)) continue;
    const fit = placeFit(o.cities, c.location, c.workType);
    const city =
      fit.kind === 'city'
        ? fit.city
        : fit.kind === 'remote'
          ? 'Remote'
          : fit.kind === 'any'
            ? 'Anywhere'
            : 'Country-wide';
    const age = c.postedAt ? (now - Date.parse(c.postedAt)) / 86_400_000 : Infinity;
    const row = (out[city] ||= { open: 0, today: 0, week: 0 });
    row.open++;
    if (age <= 1) row.today++;
    if (age <= 7) row.week++;
  }
  return out;
}

/** Today's date in India (the queue's day), YYYY-MM-DD. */
export const runDate = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export const MIGRATION_HINT = 'ZERO-DAY needs migration 010. Run supabase/migrations/010_autopilot.sql.';

/** Your settings, cities, bar and every candidate match. Null when the migration has not run. */
export async function loadAutopilot(supabase: SupabaseClient, userId: string) {
  const { data: profile, error } = await supabase
    .from('user_profiles')
    .select('autopilot, location, country, experience_years, is_fresher, vault_min_score')
    .eq('id', userId)
    .maybeSingle();
  if (isSchemaMissing(error)) return null;
  if (error) throw new Error(error.message);
  if (!profile) throw new Error('Complete onboarding first.');
  const settings = cleanAutopilot(profile.autopilot);
  const cities = settings.cities.length ? settings.cities : splitList(profile.location);

  type Row = {
    id: string;
    job_id: string;
    score: number;
    status: string;
    stage: string | null;
    applied_at: string | null;
    jobs: {
      title: string;
      employer: string | null;
      location: string | null;
      work_type: string | null;
      experience_required: string | null;
      posted_at: string | null;
      is_active: boolean;
      apply_url: string;
      resolved_url: string | null;
      companies: { name: string; ats_provider: string | null };
    };
  };
  const rows: Row[] = [];
  // A match under both 50 and your bar is never picked (notEligible), so only those above it and your applications
  // (the 60-day and per-company limits) are read: about 12,600 of 82,700 rows, where reading them all took 25 to 31 s.
  const floor = Math.min(profile.vault_min_score ?? 80, 50);
  for (let from = 0; ; from += 1000) {
    const { data, error: e } = await supabase
      .from('match_scores')
      .select(
        'id, job_id, score, status, stage, applied_at, jobs!inner(title, employer, location, work_type, experience_required, posted_at, is_active, apply_url, resolved_url, companies!inner(name, ats_provider))',
      )
      .eq('user_id', userId)
      .or(`score.gte.${floor},status.eq.applied`)
      .order('id')
      .range(from, from + 999);
    if (e) throw new Error(e.message);
    rows.push(...((data || []) as unknown as Row[]));
    if (!data || data.length < 1000) break;
  }
  const { data: tailored } = await supabase.from('tailored_resumes').select('id, job_id').eq('user_id', userId);
  const tailoredByJob = new Map((tailored || []).map((t) => [t.job_id as string, t.id as string]));

  const company = (r: Row) => r.jobs.employer || r.jobs.companies.name;
  // Only forms the extension can finish alone (Greenhouse, Lever, Ashby…): a job board's listing page has no form
  // and used to sit in a tab until the 8 minute timeout.
  const candidates: QueueCandidate[] = rows
    .filter((r) => applyLane(r.jobs).lane === 'auto')
    .map((r) => ({
      matchId: r.id,
      jobId: r.job_id,
      score: r.score,
      status: r.status,
      title: r.jobs.title,
      company: company(r),
      location: r.jobs.location,
      workType: r.jobs.work_type,
      experience: r.jobs.experience_required,
      provider: r.jobs.companies.ats_provider,
      postedAt: r.jobs.posted_at,
      isActive: r.jobs.is_active,
      postings: postingKeys(r.jobs),
    }));
  const options: Omit<PickOptions, 'limits'> = {
    settings,
    cities,
    home: homeOf(profile.country),
    bar: profile.vault_min_score ?? 80,
    years: profile.is_fresher ? 0 : (profile.experience_years ?? 0),
    maxYears: (await maxYears(supabase, userId)).max,
    applied: rows
      .filter((r) => r.status === 'applied')
      .map((r) => ({
        company: company(r),
        title: r.jobs.title,
        gmail: r.jobs.apply_url === MAIL_JOB_URL,
        stage: r.stage,
      })),
    appliedPerCompany: new Map<string, number>(),
    appliedPostings: new Set(rows.filter((r) => r.status === 'applied').flatMap((r) => postingKeys(r.jobs))),
  };
  for (const r of rows)
    if (r.status === 'applied' && isOpenApplication(r.stage)) {
      const key = companyOf({ company: company(r) });
      options.appliedPerCompany.set(key, (options.appliedPerCompany.get(key) || 0) + 1);
    }
  return { settings, cities, candidates, options, tailoredByJob };
}

const QUEUE_COLUMNS =
  'id, match_id, rank, status, reason, form_url, ats_provider, tailored_id, attempts, started_at, finished_at, confirmation, match_scores!inner(score, jobs!inner(title, employer, location, apply_url, is_active, companies!inner(name, ats_identifier)))';

/** A queue row's match score (Supabase returns the joined row as an object or a one-item array). */
const scoreOf = (m: unknown) => Number((Array.isArray(m) ? m[0] : (m as { score?: number } | null))?.score ?? 0);

/** A form left filling this long had its ZERO-DAY page closed: the 8-minute watchdog only runs while the page is open. */
const STUCK_MS = 15 * 60_000;

/**
 * Today's rows that can no longer go anywhere: queued jobs whose posting closed after the queue was built (skipped),
 * and forms left filling or submitting when the page closed (to NEEDS YOU, to check the tab). Pure.
 */
export function deadQueueRows(
  rows: { id: string; status: string; started_at: string | null; match_scores: unknown }[],
  now = Date.now(),
) {
  const first = (x: unknown) => (Array.isArray(x) ? x[0] : x) as Record<string, unknown> | undefined;
  const open = (r: (typeof rows)[number]) => first(first(r.match_scores)?.jobs)?.is_active !== false;
  return {
    closed: rows.filter((r) => r.status === 'queued' && !open(r)).map((r) => r.id),
    stuck: rows
      .filter(
        (r) =>
          (r.status === 'filling' || r.status === 'submitting') &&
          now - (Date.parse(r.started_at || '') || 0) > STUCK_MS,
      )
      .map((r) => r.id),
  };
}

/** Today's jobs ZERO-DAY left to you (the dashboard's NEEDS YOU panel). Null when migration 010 has not run. */
export async function parkedToday(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from('apply_queue')
    .select(QUEUE_COLUMNS)
    .eq('user_id', userId)
    .eq('run_date', runDate())
    .in('status', ['needs_you', 'failed'])
    .order('rank');
  if (isSchemaMissing(error)) return null;
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * Today's queue, building it the first time it is asked for (idempotent: one per day). `refresh` picks again from what
 * is eligible now for the jobs still waiting; a job already started, finished or parked today keeps its row.
 */
const LISTINGS = new Set<string>([...BOARD_PROVIDERS, ...ALERT_PROVIDERS]);

/**
 * Where a queued job's form opens. A job board's job opens on the employer form its Apply link led to (resolved_url):
 * Future PLC's Jobicy listing opened instead of its Greenhouse form, because the queue took the job for that form
 * and then opened apply_url. Pure.
 */
export function queueFormUrl(job: {
  external_id: string;
  apply_url: string;
  resolved_url?: string | null;
  companies: { ats_provider: string | null; ats_identifier: string | null };
}): string {
  const posting = job.resolved_url ? atsFromUrl(job.resolved_url) : null;
  if (posting) return applicationFormUrl(posting);
  if (job.resolved_url && LISTINGS.has(job.companies.ats_provider || '')) return job.resolved_url;
  return applicationFormUrl({
    provider: job.companies.ats_provider,
    identifier: job.companies.ats_identifier,
    externalId: job.external_id,
    applyUrl: job.apply_url,
  });
}

export async function todaysQueue(supabase: SupabaseClient, userId: string, build: boolean, refresh = false) {
  const loaded = await loadAutopilot(supabase, userId);
  if (!loaded) return null;
  const day = runDate();
  const read = () =>
    supabase.from('apply_queue').select(QUEUE_COLUMNS).eq('user_id', userId).eq('run_date', day).order('rank');
  let { data: queue, error } = await read();
  if (isSchemaMissing(error)) return null;
  if (error) throw new Error(error.message);

  const { closed, stuck } = deadQueueRows(queue || []);
  if (closed.length || stuck.length) {
    const now = new Date().toISOString();
    const set = (ids: string[], status: string, reason: string) =>
      ids.length
        ? supabase.from('apply_queue').update({ status, reason, finished_at: now }).eq('user_id', userId).in('id', ids)
        : Promise.resolve({ error: null });
    const results = await Promise.all([
      set(closed, 'skipped', 'the posting closed before its turn'),
      set(stuck, 'needs_you', 'stopped before it finished (the ZERO-DAY page was closed): check its form'),
    ]);
    const failed = results.find((r) => r.error)?.error;
    if (failed) throw new Error(failed.message);
    ({ data: queue, error } = await read());
    if (error) throw new Error(error.message);
  }

  if (refresh && queue?.length) {
    const { error: e } = await supabase
      .from('apply_queue')
      .delete()
      .eq('user_id', userId)
      .eq('run_date', day)
      .eq('status', 'queued');
    if (e) throw new Error(e.message);
    ({ data: queue, error } = await read());
    if (error) throw new Error(error.message);
  }

  if (build && (refresh || !queue?.length)) {
    const kept = new Set((queue || []).map((r) => r.match_id as string));
    const start = Math.max(0, ...(queue || []).map((r) => r.rank as number));
    // A fifth more than each pile's number, so a form that fails still leaves the day's count within reach.
    const keptIn = (pile: Pile) =>
      (queue || []).filter((r) => pileOf(scoreOf(r.match_scores), loaded.options.bar) === pile).length;
    const limit = (pile: Pile) => Math.max(0, Math.ceil(loaded.settings[pile] * 1.2) - keptIn(pile));
    const picks = pickQueue(
      loaded.candidates.filter((c) => !kept.has(c.matchId)),
      { ...loaded.options, limits: { vault: limit('vault'), overclock: limit('overclock') } },
    );
    if (picks.length) {
      const { data: jobs } = await supabase
        .from('jobs')
        .select('id, external_id, apply_url, resolved_url, companies!inner(ats_provider, ats_identifier)')
        .in(
          'id',
          picks.map((p) => p.jobId),
        );
      const byId = new Map((jobs || []).map((j) => [j.id as string, j]));
      const insert = picks.map((p, i) => {
        const job = byId.get(p.jobId) as
          | {
              external_id: string;
              apply_url: string;
              resolved_url: string | null;
              companies: { ats_provider: string | null; ats_identifier: string | null };
            }
          | undefined;
        return {
          user_id: userId,
          match_id: p.matchId,
          job_id: p.jobId,
          run_date: day,
          rank: start + i + 1,
          ats_provider: p.provider,
          tailored_id: loaded.tailoredByJob.get(p.jobId) ?? null,
          form_url: job ? queueFormUrl(job) : null,
        };
      });
      const { error: e } = await supabase
        .from('apply_queue')
        .upsert(insert, { onConflict: 'user_id,match_id,run_date' });
      if (e) throw new Error(e.message);
      ({ data: queue, error } = await read());
      if (error) throw new Error(error.message);
    }
  }
  return {
    settings: loaded.settings,
    cities: loaded.cities,
    country: countryName(loaded.options.home || ''),
    bar: loaded.options.bar,
    day,
    queue: queue || [],
    supply: supplyByCity(loaded.candidates, loaded.options),
  };
}
