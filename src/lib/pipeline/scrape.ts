// ============================
// RADAR — Scrape pipeline
// ============================
// Pulls every scrapeable company/source, upserts jobs, embeds only new or changed jobs, and closes jobs that left
// their source (see closurePolicy). Runs within a time budget and starts with the least recently scraped companies,
// so a cut-short run resumes next time; search APIs with quotas run only as often as their quota allows.

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { scrapeCompany, type ScrapedJob } from '@/lib/scraper/adapters';
import { jobKey, mapLimit, setWantedRoles, tidyLocation } from '@/lib/scraper/utils';
import { ALERT_PROVIDERS, BOARD_PROVIDERS } from '@/types';
import { ensureCompaniesSeeded } from '@/lib/scraper/seed';
import { upsertJobVectors } from '@/lib/ai/embeddings';
import { flagOn } from '@/lib/flags';
import { isAiCompany } from '@/lib/scraper/ai-companies';
import { importBoards, importShare, shareReads } from '@/lib/scraper/board-import';

export interface CompanyScrapeResult {
  company: string;
  provider: string;
  jobs: number;
  embedded: number;
  deactivated: number;
  durationMs: number;
  status: 'success' | 'partial' | 'failed' | 'skipped';
  error?: string;
}

export interface ScrapeSummary {
  totalCompanies: number;
  scraped: number;
  failed: number;
  skippedForTime: number;
  totalJobs: number;
  embedded: number;
  results: CompanyScrapeResult[];
  /** Closed-job cleanup of a full run (null when RADAR_PRUNE_CLOSED is off, absent in a targeted run). */
  pruned?: PruneReport | null;
}

interface CompanyRow {
  id: string;
  name: string;
  ats_provider: string;
  ats_identifier: string | null;
  last_scraped_at: string | null;
  /** 'jba' for a board from the public list (board-import.ts). */
  source?: string | null;
  country?: string | null;
}

// 8 since 2026-12-07: at 4, a run got through ~300 of 1,572 boards and a quarter went unread each day.
const CONCURRENCY = Number(process.env.RADAR_SCRAPE_CONCURRENCY || 8);
const UPSERT_CHUNK = 50;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

// Read as a search window capped at RADAR_MAX_JOBS_PER_COMPANY, not as the full list.
const WINDOWED_ATS = new Set(['workday', 'amazon', 'smartrecruiters']);
const ALERTS = new Set<string>(ALERT_PROVIDERS);

/**
 * When a job missing from this run's results counts as closed.
 *   · Company ATS feeds list every open job: closed after 10 h unseen (three missed runs at the 3-hour cadence), so one short or
 *     failed feed never hides live jobs.
 *   · Windowed ATS reads (Workday, Amazon, SmartRecruiters): after a week unseen.
 *   · Job boards and search APIs show only their newest results: after 5 days unseen, unless a link check
 *     confirmed the posting open in the last 2 days.
 *   · Job-alert emails carry new jobs only: after 21 days unseen, with the same link-check exception.
 * The link checks in verify.ts close board jobs sooner when their page says so.
 */
// ponytail: fixed grace periods per source kind; per-source tuning if one board's postings live much shorter.
export function closurePolicy(provider: string): { graceMs: number; liveProofMs: number | null } {
  if (WINDOWED_ATS.has(provider)) return { graceMs: 7 * DAY, liveProofMs: null };
  if (ALERTS.has(provider)) return { graceMs: 21 * DAY, liveProofMs: 2 * DAY };
  if ((BOARD_PROVIDERS as readonly string[]).includes(provider)) return { graceMs: 5 * DAY, liveProofMs: 2 * DAY };
  return { graceMs: 10 * HOUR, liveProofMs: null };
}

/**
 * Open jobs no source has listed for a month are closed, whatever their source is doing. Closing above needs a feed
 * that returned jobs (an empty or failed read must not close everything), so a company that moved ATS, leaving its old
 * board empty forever, kept its postings "open" with dead links: 73 Postman jobs from May (found 2026-11-04).
 */
const LONG_GONE_MS = 30 * DAY;

export async function closeLongGone(supabase: SupabaseClient, now = Date.now()): Promise<number> {
  const before = new Date(now - LONG_GONE_MS).toISOString();
  // Counted, not selected: PostgREST 12 fails an update that has both `or` and `select` (42703), and closes nothing.
  const { count, error } = await supabase
    .from('jobs')
    .update({ is_active: false }, { count: 'exact' })
    .eq('is_active', true)
    .lt('scraped_at', before)
    .or(`verified_at.is.null,verified_at.lt.${before}`);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * A job with an end date (expires_at, where the source gives one) is closed once that date has passed. closed_at is
 * set too, so a board that keeps listing the dead posting does not open it again on the next read (staysClosed).
 */
export async function closeExpired(supabase: SupabaseClient, now = Date.now()): Promise<number> {
  const at = new Date(now).toISOString();
  const { data, error } = await supabase
    .from('jobs')
    .update({ is_active: false, closed_at: at })
    .eq('is_active', true)
    .lt('expires_at', at)
    .select('id');
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

const PRUNE_BATCH = 300;
const PRUNE_BUDGET_MS = 30_000;
/** A finished sweep rests this long: a closed job waits a week before it can go, so about once a day is plenty. */
const PRUNE_REST_MS = 20 * HOUR;
const PRUNE_STATE = 'prune_closed_jobs';

interface PruneSweep {
  mode: 'dry' | 'on';
  examined: number;
  jobs: number;
  matches: number;
  after_scraped: string | null;
  after_id: string | null;
  /** When the last sweep ended. Its totals stay in source_state until the next one starts. */
  finished_at?: string;
}
export type PruneReport = Pick<PruneSweep, 'mode' | 'examined' | 'jobs' | 'matches'> & { done: boolean };

/**
 * Closed jobs no one's history points at leave the database with their matches (prune_closed_jobs, migration 026),
 * 300 at a time until `until`. RADAR_PRUNE_CLOSED=dry counts what =on would delete and deletes nothing; unset, nothing
 * runs. A sweep goes from the job listed longest ago to the newest closed one, and the next run carries on where this
 * one stopped (source_state), so a slow database still gets through it and the totals cover the whole sweep. A finished
 * sweep rests for PRUNE_REST_MS, so runs in between lose no scrape time to it.
 */
export async function pruneClosedJobs(supabase: SupabaseClient, until: number): Promise<PruneReport | null> {
  const mode = process.env.RADAR_PRUNE_CLOSED;
  if (mode !== 'dry' && mode !== 'on') return null;
  const { data: state } = await supabase.from('source_state').select('notes').eq('source', PRUNE_STATE).maybeSingle();
  const last = state?.notes as Partial<PruneSweep> | undefined;
  const same = last?.mode === mode;
  if (same && last.finished_at && Date.now() - Date.parse(last.finished_at) < PRUNE_REST_MS) return null;
  const sweep: PruneSweep =
    same && last.after_id
      ? (last as PruneSweep)
      : { mode, examined: 0, jobs: 0, matches: 0, after_scraped: null, after_id: null };
  let done = false;
  while (!done && Date.now() < until) {
    const { data, error } = await supabase.rpc('prune_closed_jobs', {
      mode,
      batch: PRUNE_BATCH,
      after_scraped: sweep.after_scraped,
      after_id: sweep.after_id,
    });
    if (error) {
      console.error('[SCRAPE] closed-job pruning failed:', error.message);
      break;
    }
    const r = (Array.isArray(data) ? data[0] : data) as {
      examined: number;
      jobs: number;
      matches: number;
      last_scraped: string | null;
      last_id: string | null;
    };
    sweep.examined += r.examined;
    sweep.jobs += r.jobs;
    sweep.matches += r.matches;
    done = r.examined < PRUNE_BATCH;
    if (!done) Object.assign(sweep, { after_scraped: r.last_scraped, after_id: r.last_id });
  }
  // A finished sweep keeps its totals, and the next one starts again from the oldest closed job.
  const notes = done ? { ...sweep, after_scraped: null, after_id: null, finished_at: new Date().toISOString() } : sweep;
  const { error } = await supabase.from('source_state').upsert({ source: PRUNE_STATE, notes });
  if (error) console.error('[SCRAPE] closed-job pruning lost its place:', error.message);
  return { mode, examined: sweep.examined, jobs: sweep.jobs, matches: sweep.matches, done };
}

/**
 * Search APIs with daily or monthly quotas run at most this often. So does Jobs by Workable: one read is about a
 * hundred requests, and twice a day is enough for a board that lists the last month.
 */
const QUOTA_INTERVAL: Record<string, number> = {
  jsearch: 23 * HOUR,
  googlejobs: 23 * HOUR,
  jooble: 11 * HOUR,
  workablejobs: 11 * HOUR,
};

/**
 * A failed read of Jobs by Workable is due again two hours later: its interval is manners, no quota was spent, and
 * one failed page of a hundred cost half a day of its jobs.
 */
const RETRY_FAILED_AFTER: Record<string, number> = { workablejobs: 2 * HOUR };

/** The time a failed read is recorded with: now, or early enough for dueForScrape to let the next try through. Pure. */
export function failedReadAt(provider: string, now = Date.now()): string {
  const retry = RETRY_FAILED_AFTER[provider];
  return new Date(retry ? now - (QUOTA_INTERVAL[provider] - retry) : now).toISOString();
}

/** Whether a company's feed is due this run: always, except quota-limited APIs inside their interval. Pure. */
export function dueForScrape(company: Pick<CompanyRow, 'ats_provider' | 'last_scraped_at'>, now = Date.now()) {
  const every = QUOTA_INTERVAL[company.ats_provider];
  return !every || !company.last_scraped_at || now - Date.parse(company.last_scraped_at) >= every;
}
// Europe and the Gulf, as the seed list and discovery write a company's country.
const NEAR = new Set(
  (
    'uk|united kingdom|ireland|germany|france|netherlands|belgium|luxembourg|switzerland|austria|spain|portugal|italy|' +
    'greece|cyprus|malta|sweden|denmark|norway|finland|iceland|estonia|latvia|lithuania|poland|czechia|czech republic|' +
    'slovakia|slovenia|hungary|romania|bulgaria|croatia|serbia|europe|uae|united arab emirates|saudi arabia|qatar|' +
    'kuwait|bahrain|oman'
  ).split('|'),
);
/** A company in Europe or the Gulf is read at least once a day: past this age it goes ahead of the queue. */
const NEAR_RE = new RegExp('\\b(' + [...NEAR].join('|') + ')\\b', 'i');
/** Whether a place, as a job or a board names it, is in Europe or the Gulf. Pure. */
export const nearPlace = (place: string) => NEAR_RE.test(place);
const NEAR_STALE_MS = 20 * HOUR;

/**
 * Who is read first in a run: alert mails (2), then the AI companies and the Europe and Gulf boards that are due (1),
 * then the rest by age. A board from the public list keeps its share and gets no rank here. Pure.
 */
export function readRank(c: CompanyRow, opts: { alerts: ReadonlySet<string>; ai: boolean }, now = Date.now()): number {
  if (opts.alerts.has(c.ats_provider)) return 2;
  if (opts.ai) return 1;
  const stale = !c.last_scraped_at || now - Date.parse(c.last_scraped_at) >= NEAR_STALE_MS;
  return stale && c.source !== 'jba' && NEAR.has((c.country || '').trim().toLowerCase()) ? 1 : 0;
}

/**
 * Whether a source is sitting out after failed reads. `reads` are its latest ones, newest first. Three failures in a
 * row wait 12 h from the last, four 24 h, five or more 48 h, so a broken source stops taking a turn in every run. Pure.
 */
export const sitsOut = (reads: { status: string; scraped_at: string }[], now = Date.now()): boolean =>
  !!waitOf(reads, now);
/** The wait sitsOut speaks of: the failures in a row and when the source is read again; null when it does not wait. */
export function waitOf(reads: { status: string; scraped_at: string }[], now = Date.now()) {
  const streak = reads.findIndex((r) => r.status !== 'failed');
  const failed = streak < 0 ? reads.length : streak;
  if (failed < 3) return null;
  const until = Date.parse(reads[0].scraped_at) + Math.min(48, 12 * 2 ** (failed - 3)) * HOUR;
  return now < until ? { failed, until: new Date(until).toISOString() } : null;
}

export type Waits = Map<string, { failed: number; until: string }>;
/** The sources that sit out this run (sitsOut) with their wait, from the last four days of read logs. */
export async function sittingOut(supabase: SupabaseClient): Promise<Waits> {
  const since = new Date(Date.now() - 96 * HOUR).toISOString();
  const { data: failed } = await supabase
    .from('scrape_logs')
    .select('company_id')
    .eq('status', 'failed')
    .gte('scraped_at', since)
    .limit(1000);
  const count = new Map<string, number>();
  for (const r of failed ?? []) count.set(r.company_id, (count.get(r.company_id) ?? 0) + 1);
  const ids = [...count].filter(([, n]) => n >= 3).map(([id]) => id);
  if (!ids.length) return new Map();
  // ponytail: 200 sources and 1,000 reads cover a bad day; page both if more ever fail at once.
  const { data: reads } = await supabase
    .from('scrape_logs')
    .select('company_id, status, scraped_at')
    .in('company_id', ids.slice(0, 200))
    .gte('scraped_at', since)
    .order('scraped_at', { ascending: false })
    .limit(1000);
  const by = new Map<string, { status: string; scraped_at: string }[]>();
  for (const r of reads ?? []) by.set(r.company_id, [...(by.get(r.company_id) ?? []), r]);
  return new Map(
    [...by]
      .flatMap(([id, rows]) => [[id, waitOf(rows)] as const])
      .filter((e): e is [string, NonNullable<ReturnType<typeof waitOf>>] => !!e[1]),
  );
}

/** One slow company (a hung API, a huge board) must never hold the whole run. */
const COMPANY_TIMEOUT_MS = Number(process.env.RADAR_COMPANY_TIMEOUT_MS || 60_000);
/** Search APIs run many queries (each country, each of your cities, paced to their rate limits): they get longer. */
const BOARD_TIMEOUT_MS = 170_000;

// Whitespace is normalised, so a formatting-only change (e.g. keeping paragraph breaks) does not re-embed a job.
const squash = (s: string | null) => (s || '').replace(/\s+/g, ' ').trim();

function hashJob(j: ScrapedJob): string {
  return createHash('sha1')
    .update([j.title, j.location, j.apply_url, squash(j.description)].join('\u0001'))
    .digest('hex');
}

// Every job is stored whatever experience it asks for; whether it suits someone is decided per user when scoring
// (matcher.ts). Until 2026-12-02 jobs asking for more than 3 years were dropped here and deleted from the database,
// which was right for one fresher and left a 7-year engineer with one job in the Vault: of 3,772 engineering
// postings on 79 boards, 2,323 never reached the database.

/** Money columns are integers; some boards send decimals (Himalayas: 191276.23), which failed the whole batch. */
const whole = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n));

interface Known {
  hash: string | null;
  /** RADAR opened the posting and its page said closed (migration 023). */
  closedAt: string | null;
}

async function existingJobs(supabase: SupabaseClient, companyId: string): Promise<Map<string, Known>> {
  const map = new Map<string, Known>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('jobs')
      .select('external_id, content_hash, closed_at')
      .eq('company_id', companyId)
      .range(from, from + 999);
    if (error) throw new Error('Reading existing jobs failed: ' + error.message);
    for (const row of data || []) map.set(row.external_id, { hash: row.content_hash, closedAt: row.closed_at });
    if (!data || data.length < 1000) break;
  }
  return map;
}

/**
 * Boards that list one role under another id later. Jobs by Workable is read a month back: once a role's first
 * listing is older than that and a later one (a re-post, another city) is not, the role arrives under the later id.
 */
const REKEYS = new Set(['workablejobs']);

const roleOf = (j: { employer: string | null; title: string; work_type: string | null }) =>
  [j.employer, j.title.slice(0, 300), j.work_type].join('\u0001');

/**
 * Gives a job that arrives under a new id the id its open job is stored under: the same employer, title, way of
 * working and text, on a job this read does not hold. Without it the role is stored twice, and the first one stays
 * open for as long as its page does. One stored job goes to one arriving job. Returns how many ids were kept. A read
 * that fails ends the check, and the jobs still to check arrive as new.
 */
export async function keepStoredIds(
  supabase: SupabaseClient,
  companyId: string,
  jobs: ScrapedJob[],
  known: Map<string, unknown>,
): Promise<number> {
  const arriving = new Map<string, ScrapedJob[]>();
  for (const j of jobs) if (!known.has(j.external_id)) arriving.set(roleOf(j), [...(arriving.get(roleOf(j)) || []), j]);
  if (!arriving.size || !known.size) return 0;
  const seen = new Set(jobs.map((j) => j.external_id));
  let kept = 0;
  const failed = (message: string) => (console.warn('[SCRAPE] stored ids not checked:', message), kept);

  // Open jobs of this board that the read does not hold, with a role that arrives under a new id.
  const stored = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('jobs')
      .select('external_id, title, employer, work_type')
      .eq('company_id', companyId)
      .eq('is_active', true)
      .order('external_id')
      .range(from, from + 999);
    if (error) return failed(error.message);
    for (const row of data || [])
      if (!seen.has(row.external_id) && arriving.has(roleOf(row))) stored.set(row.external_id, roleOf(row));
    if (!data || data.length < 1000) break;
  }

  const ids = [...stored.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from('jobs')
      .select('external_id, description')
      .eq('company_id', companyId)
      .in('external_id', ids.slice(i, i + 100));
    if (error) return failed(error.message);
    for (const row of data || []) {
      const waiting = arriving.get(stored.get(row.external_id) || '') || [];
      const at = waiting.findIndex((j) => squash(j.description) === squash(row.description));
      if (at < 0) continue;
      waiting.splice(at, 1)[0].external_id = row.external_id;
      kept++;
    }
  }
  return kept;
}

/**
 * Whether a job its source lists stays closed: RADAR saw its page closed and the text has not changed since. Boards
 * keep listing dead postings for days, and writing them open again brought back jobs you had reported dead. A changed
 * text is a re-post, so it opens again. Pure.
 */
export const staysClosed = (known: Known | undefined, hash: string) => !!known?.closedAt && known.hash === hash;

/**
 * Keys of the jobs open right now on companies' own ATS feeds, and of those whose own page RADAR found closed in the
 * last month. A job board listing the same employer + title is a copy: RADAR keeps the company's own posting and drops
 * the board's (no second vector, no second card), and a board copy of a posting the company closed is dead too.
 */
async function atsJobKeys(supabase: SupabaseClient): Promise<Set<string>> {
  const keys = new Set<string>();
  const month = new Date(Date.now() - 30 * DAY).toISOString();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('jobs')
      .select('title, companies!inner(name, ats_provider)')
      .or(`is_active.eq.true,closed_at.gt.${month}`)
      .is('employer', null)
      .range(from, from + 999);
    if (error) {
      console.warn('[SCRAPE] dedupe keys skipped:', error.message);
      return keys;
    }
    for (const row of (data || []) as unknown as {
      title: string;
      companies: { name: string } | { name: string }[];
    }[]) {
      const c = Array.isArray(row.companies) ? row.companies[0] : row.companies;
      if (c) keys.add(jobKey(c.name, row.title));
    }
    if (!data || data.length < 1000) break;
  }
  return keys;
}

async function scrapeOne(
  supabase: SupabaseClient,
  company: CompanyRow,
  embedBudget: { left: number; until: number },
  atsKeys: () => Promise<Set<string>>,
): Promise<CompanyScrapeResult> {
  const start = Date.now();
  const runStartedAt = new Date(start).toISOString();
  const base = { company: company.name, provider: company.ats_provider };

  try {
    const scraped = await scrapeCompany(company.ats_provider, company.ats_identifier);
    let unique = [...new Map(scraped.map((j) => [j.external_id, j])).values()];
    if ((BOARD_PROVIDERS as readonly string[]).includes(company.ats_provider)) {
      const own = await atsKeys();
      // OpenTrain's alerts hide the client; most of its posts are micro1's, which RADAR reads from micro1 itself.
      unique = unique.filter(
        (j) =>
          !own.has(jobKey(j.employer || '', j.title)) &&
          !(company.ats_provider === 'opentrain_email' && own.has(jobKey('micro1', j.title))),
      );
    }

    let embedded = 0;
    let deactivated = 0;

    if (unique.length > 0) {
      const known = await existingJobs(supabase, company.id);
      if (REKEYS.has(company.ats_provider)) {
        const kept = await keepStoredIds(supabase, company.id, unique, known);
        if (kept) console.log('[SCRAPE]', company.name, '→', kept, 'jobs kept the id they are stored under');
      }
      const rows = unique.map((j) => {
        const hash = hashJob(j);
        const unchanged = known.get(j.external_id)?.hash === hash;
        const dead = staysClosed(known.get(j.external_id), hash);
        // Every column but the text and its hash: what an unchanged job is written with.
        const meta = {
          company_id: company.id,
          external_id: j.external_id,
          title: j.title.slice(0, 300),
          // Tidied here and not in the job itself: the hash above is of the board's own text, so a stored job keeps
          // its hash and its vector, and gets the tidy location with its next read.
          location: tidyLocation(j.location) || 'Not specified',
          work_type: j.work_type,
          salary_min: whole(j.salary_min),
          salary_max: whole(j.salary_max),
          salary_currency: j.salary_currency,
          salary_period: j.salary_period ?? null,
          experience_required: j.experience_required,
          skills: j.skills,
          apply_url: j.apply_url,
          department: j.department,
          employer: j.employer,
          posted_at: j.posted_at,
          ...(j.expires_at ? { expires_at: j.expires_at } : {}),
          is_active: !dead,
          closed_at: dead ? known.get(j.external_id)!.closedAt : null,
          scraped_at: runStartedAt,
        };
        return {
          job: j,
          hash,
          unchanged,
          meta,
          row: { ...meta, description: j.description || null, content_hash: hash },
        };
      });

      // An unchanged job (same text hash) is written without its description. Writing it again stored a new copy of
      // every listed description every 3 hours: 924,500 row updates and 73 MB of dead text by 2026-12-13. The row
      // costs the same either way, and its other columns still refresh, so parser fixes reach jobs already stored.
      const idByExternal = new Map<string, string>();
      const changed = rows.filter((r) => !r.unchanged);
      for (let i = 0; i < changed.length; i += UPSERT_CHUNK) {
        const { data, error } = await supabase
          .from('jobs')
          .upsert(
            changed.slice(i, i + UPSERT_CHUNK).map((r) => r.row),
            { onConflict: 'company_id,external_id' },
          )
          .select('id, external_id');
        if (error) throw new Error('Job upsert failed: ' + error.message);
        for (const d of data || []) idByExternal.set(d.external_id, d.id);
      }
      const same = rows.filter((r) => r.unchanged);
      for (let i = 0; i < same.length; i += UPSERT_CHUNK) {
        const { error } = await supabase.from('jobs').upsert(
          same.slice(i, i + UPSERT_CHUNK).map((r) => r.meta),
          { onConflict: 'company_id,external_id' },
        );
        if (error) throw new Error('Job upsert failed: ' + error.message);
      }

      // Past the scrape budget, jobs are saved but not embedded: they keep an empty hash and embed next run,
      // so a big backlog can never push the run past the function limit and starve matching.
      const needsEmbedding =
        Date.now() > embedBudget.until
          ? []
          : rows
              .filter((r) => !r.unchanged && idByExternal.has(r.job.external_id))
              .slice(0, Math.max(0, embedBudget.left));
      embedBudget.left -= needsEmbedding.length;

      const vectorOf = (r: (typeof rows)[number]) => idByExternal.get(r.job.external_id)!;
      const fresh = needsEmbedding.length
        ? await upsertJobVectors(
            needsEmbedding.map((r) => ({
              id: vectorOf(r),
              title: r.job.title,
              description: r.job.description,
              company_name: r.job.employer || company.name,
              skills: r.job.skills,
              location: r.job.location,
            })),
          )
        : [];
      embedded = fresh.length;
      // A changed job that got no new vector now loses its old one, so a vector always matches its job's text and
      // the hourly backfill (jobs without a vector) picks the job up.
      // ponytail: until then the job is not scored for new matches; keep the old vector with a "stale" mark if a
      // mass change of descriptions ever empties the pool.
      const done = new Set(fresh);
      const outdated = rows
        .filter((r) => !r.unchanged && known.has(r.job.external_id) && idByExternal.has(r.job.external_id))
        .map(vectorOf)
        .filter((id) => !done.has(id));
      for (let i = 0; i < outdated.length; i += 200) {
        const { error } = await supabase
          .from('job_vectors')
          .delete()
          .in('job_id', outdated.slice(i, i + 200));
        if (error) console.error('[SCRAPE]', company.name, 'outdated vector cleanup failed:', error.message);
      }
    }

    // What this source stopped listing long enough ago is closed (closurePolicy), also when it lists nothing now:
    // this ran only after a read that found jobs, so a board that went empty (Shield AI's Lever since 2026-11-13,
    // ServiceNow's SmartRecruiters) kept 340 closed jobs open in matches and ZERO-DAY. One empty read still closes
    // nothing seen within the grace period.
    const { graceMs, liveProofMs } = closurePolicy(company.ats_provider);
    let stale = supabase
      .from('jobs')
      .update({ is_active: false }, { count: 'exact' }) // no select: see closeLongGone
      .eq('company_id', company.id)
      .eq('is_active', true)
      .lt('scraped_at', new Date(start - graceMs).toISOString());
    if (liveProofMs)
      stale = stale.or(`verified_at.is.null,verified_at.lt.${new Date(start - liveProofMs).toISOString()}`);
    const { count: gone, error: staleErr } = await stale;
    if (staleErr) console.error('[SCRAPE]', company.name, 'stale cleanup failed:', staleErr.message);
    deactivated = gone ?? 0;

    const durationMs = Date.now() - start;
    const status = unique.length > 0 ? 'success' : 'partial';
    await supabase
      .from('scrape_logs')
      .insert({ company_id: company.id, status, jobs_found: unique.length, duration_ms: durationMs });
    await supabase.from('companies').update({ last_scraped_at: new Date().toISOString() }).eq('id', company.id);

    console.log('[SCRAPE]', company.name, '→', unique.length, 'jobs,', embedded, 'embedded,', deactivated, 'closed');
    return { ...base, jobs: unique.length, embedded, deactivated, durationMs, status };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const durationMs = Date.now() - start;
    await supabase.from('scrape_logs').insert({
      company_id: company.id,
      status: 'failed',
      jobs_found: 0,
      error_message: message.slice(0, 1000),
      duration_ms: durationMs,
    });
    // Still bump last_scraped_at so a permanently broken source doesn't block the queue.
    await supabase
      .from('companies')
      .update({ last_scraped_at: failedReadAt(company.ats_provider) })
      .eq('id', company.id);
    console.error('[SCRAPE]', company.name, 'FAILED:', message);
    return { ...base, jobs: 0, embedded: 0, deactivated: 0, durationMs, status: 'failed', error: message };
  }
}

/** scrapeOne with a time limit: past it the company is logged as failed, moved to the back of the queue, and the run moves on. */
async function scrapeWithin(
  supabase: SupabaseClient,
  company: CompanyRow,
  embedBudget: { left: number; until: number },
  atsKeys: () => Promise<Set<string>>,
): Promise<CompanyScrapeResult> {
  const limit = (BOARD_PROVIDERS as readonly string[]).includes(company.ats_provider)
    ? BOARD_TIMEOUT_MS
    : COMPANY_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<CompanyScrapeResult>((resolve) => {
    timer = setTimeout(async () => {
      const error = 'timed out after ' + limit / 1000 + 's';
      console.error('[SCRAPE]', company.name, error);
      await supabase.from('scrape_logs').insert({
        company_id: company.id,
        status: 'failed',
        jobs_found: 0,
        error_message: error,
        duration_ms: limit,
      });
      await supabase
        .from('companies')
        .update({ last_scraped_at: failedReadAt(company.ats_provider) })
        .eq('id', company.id);
      resolve({
        company: company.name,
        provider: company.ats_provider,
        jobs: 0,
        embedded: 0,
        deactivated: 0,
        durationMs: limit,
        status: 'failed',
        error,
      });
    }, limit);
  });
  try {
    return await Promise.race([scrapeOne(supabase, company, embedBudget, atsKeys), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/** Your job-alert emails, read now unless they were read within the hour, so a scan scores the jobs they brought. */
export async function readAlertsIfStale(supabase: SupabaseClient, budgetMs = 60_000) {
  const { data, error } = await supabase
    .from('companies')
    .select('id, last_scraped_at')
    .eq('is_active', true)
    .in('ats_provider', ALERT_PROVIDERS);
  if (error) throw new Error('Reading alert sources failed: ' + error.message);
  const due = (data || []).filter((c) => !c.last_scraped_at || Date.now() - Date.parse(c.last_scraped_at) > HOUR);
  return due.length ? runScrape(supabase, { budgetMs, companyIds: due.map((c) => c.id) }) : null;
}

export async function runScrape(
  supabase: SupabaseClient,
  opts: { budgetMs?: number; companyIds?: string[] } = {},
): Promise<ScrapeSummary> {
  const deadline = Date.now() + (opts.budgetMs ?? 200_000);
  // A targeted run with nothing to read (a Gmail sync whose alert sources did not load) reads nothing. An empty list
  // used to mean every source, with the closed-job cleanup, from a button press.
  if (opts.companyIds && !opts.companyIds.length)
    return { totalCompanies: 0, scraped: 0, failed: 0, skippedForTime: 0, totalJobs: 0, embedded: 0, results: [] };
  const boards = await ensureCompaniesSeeded(supabase);
  // Titles outside software are kept for the roles some account chose. A failed read keeps the list of the last run.
  const { data: roles, error: rolesError } = await supabase.from('user_profiles').select('current_role');
  if (rolesError) console.error('[SCRAPE] the chosen roles could not be read:', rolesError.message);
  else setWantedRoles((roles || []).map((r: { current_role: string | null }) => r.current_role));
  let pruned: PruneReport | null | undefined;
  // Housekeeping belongs to the full loop; a targeted run (a few sources, on request) skips it.
  if (!opts.companyIds?.length) {
    // Closed jobs give their space back. A closing job loses its vector at once (trigger, migration 026); the job and
    // its matches go only with RADAR_PRUNE_CLOSED=on, which cannot be undone, so it stays off until the owner turns it on.
    pruned = await pruneClosedJobs(supabase, Date.now() + PRUNE_BUDGET_MS);
    if (pruned) console.log('[SCRAPE] closed jobs:', JSON.stringify(pruned));
    // A board that answered 404 on every read for a week is gone: stop reading it (retire_dead_boards, 022).
    const { data: retired, error: deadErr } = await supabase.rpc('retire_dead_boards');
    if (deadErr) console.error('[SCRAPE] dead boards:', deadErr.message);
    else if (retired) console.log('[SCRAPE] stopped reading', retired, 'boards that answered 404 for a week');
    const closed = await closeLongGone(supabase).catch(
      (e) => (console.error('[SCRAPE] long-gone close failed:', e), 0),
    );
    if (closed) console.log('[SCRAPE] closed', closed, 'jobs no source has listed for a month');
    const expired = await closeExpired(supabase).catch((e) => (console.error('[SCRAPE] expiry close failed:', e), 0));
    if (expired) console.log('[SCRAPE] closed', expired, 'jobs past their end date');
    if (boards) await importBoards(supabase, boards).catch((e) => console.error('[IMPORT]', (e as Error).message));
  }

  // 1,000 rows a request (PostgREST's cap): with 1,052 companies one unpaged read left the last 52 out.
  const all: CompanyRow[] = [];
  for (let from = 0; ; from += 1000) {
    let query = supabase
      .from('companies')
      .select('id, name, ats_provider, ats_identifier, last_scraped_at, source, country')
      .eq('is_active', true)
      .not('ats_provider', 'is', null)
      .neq('ats_provider', 'custom')
      .order('last_scraped_at', { ascending: true, nullsFirst: true })
      .order('id')
      .range(from, from + 999);
    if (opts.companyIds?.length) query = query.in('id', opts.companyIds);
    const { data, error } = await query;
    if (error || !data) throw new Error('Failed to load companies: ' + (error?.message || 'no data'));
    all.push(...(data as CompanyRow[]));
    if (data.length < 1000) break;
  }
  // A source that failed three times in a row waits (sitsOut). A read someone asked for by id is never held back.
  const out = opts.companyIds?.length
    ? (new Map() as Waits)
    : await sittingOut(supabase).catch(
        (e) => (console.error('[SCRAPE] backoff:', (e as Error).message), new Map() as Waits),
      );
  if (out.size) console.log('[SCRAPE]', out.size, 'sources wait after three failed reads in a row');
  const companies = all.filter((c) => opts.companyIds?.length || (dueForScrape(c) && !out.has(c.id)));
  // Your alert emails first: in a queue of 3,681 sources they waited their turn and went a day unread (2026-12-07).
  // Then the AI companies (ai_feeds flag): a run reads about 300 boards, so the rest wait their turn but these never do.
  const ai = flagOn('ai_feeds');
  // A Europe or Gulf board unread for 20 hours goes with them, so each is read once a day at least.
  const rank = (c: CompanyRow) =>
    readRank(c, {
      alerts: ALERTS,
      ai: ai && isAiCompany({ provider: c.ats_provider, identifier: c.ats_identifier, name: c.name }),
    });
  companies.sort((a, b) => rank(b) - rank(a));
  // Boards from the public list get a fixed share of the reads (board-import.ts), never the whole run.
  // With the flag off they stay in the table unread.
  const queue = opts.companyIds?.length ? companies : shareReads(companies, flagOn('board_import') ? importShare() : 0);

  // Only the full loop makes vectors. A targeted run is part of someone's scan or sync, and those never use RADAR's own
  // Gemini key: its new jobs are scored by their title until the embed job reaches them, within 20 minutes or so.
  const embedBudget = {
    left: opts.companyIds ? 0 : Number(process.env.RADAR_MAX_EMBEDS_PER_RUN || 2000),
    until: deadline - 25_000,
  };
  // Read once per run, and only when a job board is scraped in it.
  let keys: Promise<Set<string>> | null = null;
  const atsKeys = () => (keys ??= atsJobKeys(supabase));
  const results = await mapLimit(queue, CONCURRENCY, async (company) => {
    // Leave ~25s for the in-flight companies to finish before the function limit.
    if (Date.now() > deadline - 25_000) {
      return {
        company: company.name,
        provider: company.ats_provider,
        jobs: 0,
        embedded: 0,
        deactivated: 0,
        durationMs: 0,
        status: 'skipped' as const,
      };
    }
    return scrapeWithin(supabase, company, embedBudget, atsKeys);
  });

  return {
    totalCompanies: queue.length,
    scraped: results.filter((r) => r.status === 'success' || r.status === 'partial').length,
    failed: results.filter((r) => r.status === 'failed').length,
    skippedForTime: results.filter((r) => r.status === 'skipped').length,
    totalJobs: results.reduce((s, r) => s + r.jobs, 0),
    embedded: results.reduce((s, r) => s + r.embedded, 0),
    results,
    pruned,
  };
}
