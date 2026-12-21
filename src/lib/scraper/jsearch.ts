/* eslint-disable @typescript-eslint/no-explicit-any */
// JSearch (job postings Google for Jobs lists, read through RapidAPI) as a source each account steers: its own search
// terms, places and posting age, spent inside a daily request budget per account and for everyone. The key comes from
// the environment and is only ever sent in the request header.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { atsFromUrl } from '@/lib/apply/form';
import { locatedInIndia } from '@/lib/geo/city-companies';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { takeUsage, usageDay } from '@/lib/usage';
import { fetchJson, finalizeJob, htmlToText, isRelevantTitle, jobKey, toIso, type ScrapedJob } from './utils';

export const JSEARCH = 'jsearch';
export const DEFAULT_TERMS = [
  'AI engineer',
  'ML engineer',
  'LLM engineer',
  'GenAI',
  'agentic AI',
  'applied AI',
  'forward deployed engineer',
  'MTS',
  'founding engineer',
  'applied scientist',
  'research engineer',
  'solutions engineer',
  'full stack',
  'backend',
  'SDE',
];
export const DEFAULT_PLACES = ['India', 'Remote', 'Worldwide'];
export const POSTED = ['today', '3days', 'week', 'month'] as const;

const words = (max: number) =>
  z
    .array(z.string().trim().min(1).max(60))
    .max(max)
    .transform((list) => [...new Map(list.map((w) => [w.toLowerCase(), w])).values()]);
export const jsearchSettings = z.object({
  terms: words(40).default(DEFAULT_TERMS),
  places: words(12).default(DEFAULT_PLACES),
  posted: z.enum(POSTED).default('week'),
});
export type JsearchSettings = z.infer<typeof jsearchSettings>;
/** Saved settings as the adapter uses them: anything missing or malformed falls back to the defaults. */
export const readSettings = (raw: unknown): JsearchSettings =>
  jsearchSettings.safeParse(raw ?? {}).data ?? jsearchSettings.parse({});

/** Requests a day: one account's share, and everyone's together (the free plan of the API is 200 a month). */
export const jsearchCaps = () => ({
  user: Math.max(0, Number(process.env.RADAR_JSEARCH_USER_DAILY ?? 6) || 0),
  total: Math.max(0, Number(process.env.RADAR_JSEARCH_DAILY ?? 6) || 0),
});

export interface JsearchQuery {
  query: string;
  country?: string;
  remote?: boolean;
}

const ANYWHERE = /^(remote|worldwide|world wide|anywhere|global)$/i;

/** Every search this account's settings stand for, term by term so the first terms are covered first. */
export function queriesFor(s: JsearchSettings): JsearchQuery[] {
  return s.terms.flatMap((term) =>
    s.places.map((place) => {
      if (/^remote$/i.test(place)) return { query: `${term} remote jobs in India`, country: 'in', remote: true };
      if (ANYWHERE.test(place)) return { query: `${term} remote jobs`, remote: true };
      // The API searches one country at a time (default: us). A place in India is searched there; any other place is
      // left to the words of the query.
      return { query: `${term} jobs in ${place}`, ...(locatedInIndia(place) ? { country: 'in' } : {}) };
    }),
  );
}

/**
 * Which search runs next. Each day starts where the day before stopped, so a short budget still walks the whole list
 * over a few days with nothing to remember.
 */
export const pickQuery = (queries: JsearchQuery[], day: string, usedToday: number, perDay: number) =>
  queries[(Math.floor(Date.parse(day) / 86_400_000) * Math.max(perDay, 1) + usedToday) % queries.length];

const AGGREGATOR =
  /(^|\.)(linkedin\.com|indeed\.[a-z.]+|glassdoor\.[a-z.]+|ziprecruiter\.[a-z.]+|naukri\.com|foundit\.in|monster\.[a-z.]+|simplyhired\.[a-z.]+|talent\.com|jooble\.org|adzuna\.[a-z.]+|shine\.com|timesjobs\.com|bebee\.com|jobrapido\.com|learn4good\.com|jobgether\.com|careerjet\.[a-z.]+|whatjobs\.com|trabajo\.org|recruit\.net|expertini\.com)$/i;
const host = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/**
 * The link to apply at: the employer's ATS page when the posting lists one, else the employer's own page, else what
 * the API put first. Aggregator copies come last.
 */
export function applyLink(item: any): string {
  const links: string[] = [
    ...(Array.isArray(item.apply_options) ? item.apply_options.map((o: any) => o?.apply_link) : []),
    item.job_apply_link,
  ].filter((l): l is string => typeof l === 'string' && /^https?:\/\//.test(l));
  return links.find((l) => atsFromUrl(l)) || links.find((l) => !AGGREGATOR.test(host(l))) || item.job_apply_link || '';
}

const PERIOD: Record<string, 'year' | 'month' | 'hour'> = { YEAR: 'year', MONTH: 'month', HOUR: 'hour' };

/** One posting of the API as a job, or null when it is not one RADAR lists. Pure. */
export function toJob(item: any, now = Date.now()): ScrapedJob | null {
  if (!item?.job_id || !item.job_title || !isRelevantTitle(item.job_title)) return null;
  const apply_url = applyLink(item);
  if (!apply_url) return null;
  const expires = item.job_offer_expiration_datetime_utc ? Date.parse(item.job_offer_expiration_datetime_utc) : NaN;
  if (expires < now) return null;
  const period = PERIOD[String(item.job_salary_period || '').toUpperCase()];
  const times = period === 'month' ? 12 : 1;
  const pay = (v: unknown) => (Number(v) > 0 ? Math.round(Number(v) * times) : null);
  return finalizeJob({
    external_id: `jsearch:${item.job_id}`,
    title: htmlToText(item.job_title),
    description: htmlToText(item.job_description || '') + `\n\nSource: JSearch (${item.job_publisher || 'web'})`,
    location:
      [item.job_city, item.job_state, item.job_country].filter(Boolean).join(', ') ||
      item.job_location ||
      (item.job_is_remote ? 'Remote' : ''),
    apply_url,
    department: null,
    salary_min: pay(item.job_min_salary),
    salary_max: pay(item.job_max_salary),
    salary_currency: item.job_salary_currency || null,
    salary_period: pay(item.job_min_salary) || pay(item.job_max_salary) ? (period ?? null) : null,
    posted_at: item.job_posted_at_timestamp ? toIso(item.job_posted_at_timestamp) : null,
    employer: item.employer_name || null,
    expires_at: Number.isFinite(expires) ? new Date(expires).toISOString() : null,
  });
}

type Search = (q: JsearchQuery, posted: string) => Promise<any[]>;

/** One request to the API. No retry: a second try would spend a second unit of the budget. */
export const searchWith =
  (key: string): Search =>
  async (q, posted) => {
    const data = await fetchJson<any>(
      'https://jsearch.p.rapidapi.com/search?' +
        new URLSearchParams({
          query: q.query,
          page: '1',
          num_pages: '1',
          date_posted: posted,
          ...(q.country ? { country: q.country } : {}),
          ...(q.remote ? { work_from_home: 'true' } : {}),
        }),
      {
        headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': 'jsearch.p.rapidapi.com' },
        timeoutMs: 15_000,
        retries: 0,
      },
    );
    return Array.isArray(data?.data) ? data.data : Array.isArray(data?.data?.jobs) ? data.data.jobs : [];
  };

export interface JsearchRun {
  jobs: ScrapedJob[];
  requests: number;
  accounts: number;
  /** Why the run ended: every account is at its share, the total for the day is spent, or nobody has it on. */
  stopped: 'accounts done' | 'daily total spent' | 'nobody has it on' | 'not set up';
}

/**
 * One day's searches for every account that switched JSearch on. Accounts take turns, one request each, so a small
 * total is shared fairly; a unit is taken from the meter before each request, and the run ends cleanly when the meter
 * says no. The same posting found twice (same link, or same employer and title) is kept once.
 */
export async function runJsearch(
  supabase: SupabaseClient,
  search: Search,
  caps = jsearchCaps(),
  now = Date.now(),
): Promise<JsearchRun> {
  const { data, error } = await supabase
    .from('user_sources')
    .select('user_id, settings')
    .eq('source', JSEARCH)
    .eq('enabled', true)
    .order('user_id');
  if (error) {
    if (isSchemaMissing(error)) return { jobs: [], requests: 0, accounts: 0, stopped: 'not set up' };
    throw new Error('Reading JSearch settings failed: ' + error.message);
  }
  const accounts = (data || []).map((r) => {
    const settings = readSettings(r.settings);
    return { id: r.user_id as string, settings, queries: queriesFor(settings), used: 0, done: false };
  });
  const run: JsearchRun = { jobs: [], requests: 0, accounts: accounts.length, stopped: 'nobody has it on' };
  if (!accounts.length) return run;

  const day = usageDay(now);
  const seen = new Set<string>();
  run.stopped = 'accounts done';
  while (accounts.some((a) => !a.done)) {
    for (const a of accounts.filter((x) => !x.done)) {
      if (!a.queries.length || a.used >= a.queries.length) {
        a.done = true;
        continue;
      }
      const took = await takeUsage(supabase, a.id, JSEARCH, caps);
      if (took === 'missing') return { ...run, stopped: 'not set up' };
      if (took === 'over') {
        a.done = true;
        continue;
      }
      const q = pickQuery(a.queries, day, a.used, caps.user);
      a.used++;
      run.requests++;
      const items = await search(q, a.settings.posted).catch((e: Error) => {
        console.warn('[SCRAPE] JSearch search failed for "' + q.query + '":', e.message);
        return [];
      });
      for (const item of items) {
        const job = toJob(item, now);
        if (!job) continue;
        const keys = [job.external_id, job.apply_url.split('?')[0], jobKey(job.employer || '', job.title)];
        if (keys.some((k) => seen.has(k))) continue;
        keys.forEach((k) => seen.add(k));
        run.jobs.push(job);
      }
    }
  }
  if (caps.total && run.requests >= caps.total) run.stopped = 'daily total spent';
  return run;
}
