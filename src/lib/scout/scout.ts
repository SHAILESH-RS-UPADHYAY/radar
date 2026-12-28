// Scout (Recon to its users; flag scout, migrations 042 and 045): your saved searches run on their own
// (scripts/recon.ts under pm2), and what they find waits in the Inbox for a Yes, No or Later. A search leaves a job out
// by its card first (cardDrop), then by its JD (jdDrop); each run counts what every filter left out. Each found job
// carries how much of its asks your resume covers and its warnings: ghost (listed for weeks, maybe not hiring),
// repost (the same role at the same company came back under a new id) and "exp not stated". One digest per account per
// run. Scout reads only jobs RADAR already scored for you.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { canUse } from '@/lib/plans';
import { matchedRole } from '@/lib/ai/matcher';
import { loadApplied, repeatOf, type Applied, type Listing } from '@/lib/apply/applied';
import { bucketMin, overMax, overMaxStored, requiredYears, seniorTitle } from '@/lib/experience';
import { placeFit } from '@/lib/geo/city-companies';
import { countryLimit } from '@/lib/geo/country-limit';
import { abroadOffer } from '@/lib/geo/sponsorship';
import { abroadPlace } from '@/lib/discovery/filters';
import { homeCountry } from '@/lib/discovery/home';
import { maxYears } from '@/lib/discovery/max-years';
import { every } from '@/lib/discovery/reads';
import { isAiCompany } from '@/lib/scraper/ai-companies';
import { companyKey, mapLimit } from '@/lib/scraper/utils';
import { convert, yearlyPay } from '@/lib/apply/pay';
import { usdRates, type Rates } from '@/lib/apply/fx';
import { dropWords, withDefaults, type Drop, type SavedSearch } from './search';

const DAY = 86_400_000;
/** A posting older than this and still listed is flagged as a possible ghost job. */
export const GHOST_DAYS = 30;
/** The tag of a kept job whose JD says nothing about years, when the search has a maximum. */
const EXP_NOT_STATED = 'exp not stated';
/**
 * Every run judges the matches first seen in these days again, except those in the inbox: a job without its own vector
 * gets an estimated score first and the real one days later, and a search may have been edited since.
 * ponytail: a real score that takes longer than this is missed; look back further if the embedding queue grows.
 */
const LOOK_BACK = 7 * DAY;

/** What the filters read of a match. */
export interface Card {
  score: number;
  jobs: Listing & {
    location: string | null;
    work_type: string | null;
    experience_required: string | null;
    salary_min: number | null;
    salary_max: number | null;
    salary_currency: string | null;
    salary_period: string | null;
  };
}
export interface Candidate extends Card {
  id: string;
  job_id: string;
  matching_skills: string[] | null;
  missing_skills: string[] | null;
  /** When RADAR first scored it for you. */
  first_seen_at: string;
  jobs: Card['jobs'] & { posted_at: string | null };
}

const lower = (s: string | null | undefined) => (s || '').toLowerCase();
type Role = { job_id: string; jobs: Pick<Card['jobs'], 'title' | 'employer' | 'companies'> };
const roleKey = (c: Role) =>
  lower(c.jobs.employer || c.jobs.companies?.name) +
  '|' +
  lower(c.jobs.title)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** The words as written, whole, a plural s allowed: "ai" is in "AI/ML Developer" and not in "Retail Trainee". */
const inTitle = (title: string, term: string) =>
  new RegExp(`(^|[^a-z0-9])${lower(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?($|[^a-z0-9])`).test(lower(title));

const takes = (title: string, term: string) => inTitle(title, term) || !!matchedRole([term], title, true);

/** A senior title, beyond the words you wrote yourself: a search for "Product Manager" wants that Manager, no Senior one. */
const tooSenior = (title: string, terms: string[]) => {
  const words = (s: string) => lower(s).split(/[^a-z0-9]+/);
  const yours = new Set(terms.filter((t) => takes(title, t)).flatMap(words));
  return (
    seniorTitle(title) &&
    seniorTitle(
      words(title)
        .filter((w) => !yours.has(w))
        .join(' '),
    )
  );
};

/**
 * Why a saved search leaves this job out, read from its card alone, or null. `rates` compares pay in two currencies;
 * a job whose pay is not stated, or cannot be compared, stays. `home` is the country you live in (homeCountry). Pure.
 */
export function cardDrop(search: SavedSearch, c: Card, rates: Rates | null, home = 'india'): Drop | null {
  const s = withDefaults(search);
  const j = c.jobs;
  if (c.score < s.min_score) return 'score';
  // As written, or the same role in other words: "ML engineer" takes a "Machine Learning Developer".
  if (s.terms.length && !s.terms.some((t) => takes(j.title, t))) return 'title';
  const fit = placeFit(s.places, j.location, j.work_type);
  // With the remote filter on, an open remote job is wanted whatever cities you listed.
  if (fit.kind === 'elsewhere' || (fit.kind === 'remote' && !fit.wanted && s.remote === 'any')) return 'place';
  if (s.max_years !== null && overMax(j.title, null, s.max_years) && tooSenior(j.title, s.terms)) return 'senior';
  if (s.remote !== 'any') {
    if (j.work_type !== 'remote' && !/\bremote\b|^\s*(?:anywhere|worldwide)\b/i.test(j.location || ''))
      return 'notRemote';
    if (s.remote === 'anywhere' && abroadPlace(j.location, j.work_type, home)) return 'remoteLimited';
  }
  const company = {
    provider: j.companies?.ats_provider,
    identifier: j.companies?.ats_identifier,
    name: j.employer || j.companies?.name,
  };
  if (s.ai_only && !isAiCompany(company)) return 'notAi';
  if (s.pay_floor && s.pay_currency) {
    const pay = yearlyPay(j);
    const same = pay === null ? null : convert(pay, j.salary_currency!, s.pay_currency, rates);
    if (same !== null && same < s.pay_floor) return 'pay';
  }
  return null;
}

/** The fewest years a job asks for: from its JD, else from the bucket stored with it. Null: not stated. */
const yearsOf = (c: Card, jd: string | null) =>
  (jd === null ? null : requiredYears(c.jobs.title, jd).min) ?? bucketMin(c.jobs.experience_required);

/** Why a saved search leaves out a job its card let through, or null. `jd` null: the JD was not read. Pure. */
export function jdDrop(search: SavedSearch, c: Card, jd: string | null, home = 'india'): Drop | null {
  const s = withDefaults(search);
  const j = c.jobs;
  if (s.max_years !== null && overMax(j.title, yearsOf(c, jd), s.max_years) === 'years') return 'years';
  if (jd === null) return null;
  if (s.remote === 'anywhere' && countryLimit(jd, home)) return 'remoteLimited';
  if (s.visa && abroadPlace(j.location, j.work_type, home) && !abroadOffer(`${j.location || ''}\n${jd}`)) return 'visa';
  return null;
}

/** What Preferences > Max experience required leaves out of the inbox, whatever its search allows, or null. Pure. */
function overPreferences(c: Card, max: number | null, terms: string[] = []): Drop | null {
  const over = overMaxStored(c.jobs.title, c.jobs.experience_required, max);
  if (over === 'title') return tooSenior(c.jobs.title, terms) ? 'senior' : null;
  return over && 'years';
}

/** A posting or a role you applied to already, through this listing or another. */
const repeats = (applied: readonly Applied[], { jobs }: Pick<Card, 'jobs'>) => !!repeatOf(applied, jobs);

/** How much of the job's listed asks your resume covers, 0 to 100. Pure. */
export const coverage = (c: Pick<Candidate, 'matching_skills' | 'missing_skills'>) => {
  const have = c.matching_skills?.length || 0;
  const all = have + (c.missing_skills?.length || 0);
  return all ? Math.round((have / all) * 100) : 0;
};

/** Ghost and repost warnings for one job. `seen`: company|title → job ids among your matches. Pure. */
export function warnings(c: Candidate, seen: Map<string, Set<string>>, now: number): string[] {
  const out: string[] = [];
  const since = Date.parse(c.jobs.posted_at || c.first_seen_at);
  if (Number.isFinite(since) && now - since > GHOST_DAYS * DAY) out.push('ghost');
  if ([...(seen.get(roleKey(c)) || [])].some((id) => id !== c.job_id)) out.push('repost');
  return out;
}

const PAGE = 1000; // PostgREST gives at most this many rows a read
const ITEM =
  'id, status, coverage, flags, created_at, match_id, search_id, saved_searches(name), match_scores!inner(score, status, missing_skills, jobs!inner(is_active, title, location, work_type, employer, external_id, apply_url, resolved_url, experience_required, salary_min, salary_max, salary_currency, salary_period, companies(name, ats_provider, ats_identifier)))';
interface Item {
  id: string;
  status: string;
  created_at: string;
  search_id: string | null;
  match_id: string;
  match_scores: Card;
}

/**
 * The undecided inbox: the newest run first, its best match on top. `out` names the filter that leaves an item out
 * today: the maximum in Preferences, or a filter set on its search after it was found, so a change tidies the inbox at
 * once. Nothing is deleted. A search's filter spares an item another search takes and one whose search is gone; an item
 * you put off (Later) always stays. A job no longer on offer is not listed: its posting closed, or you dismissed it,
 * applied to it, or applied to the same role elsewhere.
 */
export async function waiting(supabase: SupabaseClient, userId: string) {
  const [mine, { max }, home, applied] = await Promise.all([
    supabase.from('saved_searches').select('*').eq('user_id', userId),
    maxYears(supabase, userId),
    homeCountry(supabase, userId),
    loadApplied(supabase, userId).catch((e: Error) => e),
  ]);
  if (mine.error) return { error: mine.error };
  if (applied instanceof Error) return { error: applied };
  const searches = (mine.data || []) as SavedSearch[];
  const rows: Item[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('scout_items')
      .select(ITEM)
      .eq('user_id', userId)
      .in('status', ['new', 'later'])
      .in('match_scores.status', ['new', 'saved'])
      .eq('match_scores.jobs.is_active', true)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return { error };
    rows.push(...((data || []) as unknown as Item[]));
    if ((data?.length || 0) < PAGE) break;
  }
  // No JD and no currency rates here: the worker checked both when it added the item.
  const drop = (s: SavedSearch, c: Card) => cardDrop(s, c, null, home) ?? jdDrop(s, c, null, home);
  const items = rows
    .filter((i) => !repeats(applied, i.match_scores))
    .map((i) => {
      if (i.status !== 'new') return { ...i, out: null };
      const c = i.match_scores;
      const own = searches.find((s) => s.id === i.search_id);
      const out = own ? drop(own, c) : null;
      return {
        ...i,
        out: overPreferences(c, max, own?.terms) ?? (out && searches.some((s) => !drop(s, c)) ? null : out),
      };
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.match_scores.score - a.match_scores.score);
  return { items };
}

const YES =
  'id, status, coverage, flags, created_at, match_id, tailor_state, tailor_at, tailor_tries, tailor_error, saved_searches(name), match_scores!inner(score, status, missing_skills, jobs!inner(id, external_id, is_active, title, location, work_type, employer, experience_required, apply_url, resolved_url, companies(name, ats_provider, ats_identifier)))';
/** An item you said Yes to, with how far its tailoring is and what ↯ HACK needs to open its form. */
export interface YesItem extends Omit<Item, 'search_id'> {
  tailor_state: 'queued' | 'running' | 'ready' | 'failed';
  tailor_at: string;
  tailor_tries: number;
  tailor_error: string | null;
  /** Applications this company has from you. */
  sent?: number;
}
/**
 * The jobs you said Yes to that still wait for your HACK, newest first, each with how many applications its company
 * has from you. One you applied to (through any listing), took out of the Vault or took off the list is not here, nor is
 * one whose posting closed. `items` is null before migration 049.
 */
export async function saidYes(supabase: SupabaseClient, userId: string) {
  const reading = loadApplied(supabase, userId).catch((e: Error) => e);
  const rows: YesItem[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('scout_items')
      .select(YES)
      .eq('user_id', userId)
      .eq('status', 'yes')
      .not('tailor_state', 'is', null)
      .eq('match_scores.status', 'saved')
      .eq('match_scores.jobs.is_active', true)
      .order('decided_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return isSchemaMissing(error) ? { items: null } : { items: null, error };
    rows.push(...((data || []) as unknown as YesItem[]));
    if ((data?.length || 0) < PAGE) break;
  }
  const applied = await reading;
  if (applied instanceof Error) return { items: null, error: applied };
  const firm = (c: Card) => companyKey(c.jobs.employer || c.jobs.companies?.name || '');
  return {
    items: rows
      .filter((i) => !repeats(applied, i.match_scores))
      .map((i) => ({ ...i, sent: applied.filter((a) => companyKey(a.company) === firm(i.match_scores)).length })),
  };
}

/** The dashboard's Recon link: null hides it (flag off for this account, or migration 042 missing); `waiting` is how
 * many new jobs the inbox shows, null when the count failed. */
export async function reconBadge(supabase: SupabaseClient, userId: string): Promise<{ waiting: number | null } | null> {
  if (!(await flagFor(supabase, userId, 'scout'))) return null;
  const { items, error } = await waiting(supabase, userId);
  if (error) return isSchemaMissing(error) ? null : { waiting: null };
  return { waiting: items.filter((i) => i.status === 'new' && !i.out).length };
}

/** What one search did in one run. */
export interface SearchRun {
  id: string;
  /** Open matches of the last 7 days that are not in the inbox yet. */
  looked: number;
  fit: number;
  /** Each job left out counts once, under the first filter that left it out. */
  dropped: Partial<Record<Drop, number>>;
}
/** One search's line in the worker's log. By id: names are what people typed. Pure. */
export const runLine = (r: SearchRun) => {
  const out = dropWords(r.dropped);
  return `search ${r.id.slice(0, 8)}: looked at ${r.looked} matches, ${r.fit} fit${out && ', left out: ' + out}`;
};

const ROLE = 'id, job_id, jobs!inner(title, employer, companies(name))';
const MATCH =
  'id, job_id, score, matching_skills, missing_skills, first_seen_at, scout_items(id), jobs!inner(title, location, work_type, posted_at, employer, external_id, apply_url, resolved_url, is_active, experience_required, salary_min, salary_max, salary_currency, salary_period, companies(name, ats_provider, ats_identifier))';
type Match = Candidate & { jobs: { is_active: boolean }; scout_items?: { id: string }[] };

/** One account's searches. Throws when a read or a write fails: the next run looks at the same days again. */
async function scoutAccount(
  supabase: SupabaseClient,
  userId: string,
  list: SavedSearch[],
  rates: Rates | null,
  now: number,
) {
  const read = (select: string, statuses: string[], since: number) =>
    Promise.all(statuses.map((st) => every(supabase, userId, select, st, new Date(since).toISOString())));
  const [fresh, past, applied, home] = await Promise.all([
    read(MATCH, ['new', 'saved'], now - LOOK_BACK),
    // A repost is spotted against 60 days of your matches, by title and company alone.
    read(ROLE, ['new', 'saved', 'applied', 'dismissed'], now - 60 * DAY),
    loadApplied(supabase, userId),
    homeCountry(supabase, userId),
  ]);
  const failed = [...fresh, ...past].find((r) => r.error);
  if (failed) throw new Error('reading matches: ' + failed.error.message);
  const seen = new Map<string, Set<string>>();
  for (const c of past.flatMap((r) => r.data || []) as Role[])
    seen.set(roleKey(c), (seen.get(roleKey(c)) || new Set()).add(c.job_id));
  const open = (fresh.flatMap((r) => r.data || []) as Match[])
    .filter((c) => c.jobs.is_active && !c.scout_items?.length && !repeats(applied, c))
    .sort((a, b) => b.score - a.score);

  const passes = list.map((s) => {
    const run: SearchRun = { id: s.id, looked: 0, fit: 0, dropped: {} };
    const drop = (why: Drop | null) => {
      if (why) run.dropped[why] = (run.dropped[why] || 0) + 1;
      return !!why;
    };
    run.looked = open.length;
    return { s, run, drop, kept: open.filter((c) => !drop(cardDrop(s, c, rates, home))) };
  });

  // Only the JDs of jobs whose card fits, 100 at a time, and none kept once it is judged.
  const items = new Map<string, Record<string, unknown>>();
  const ids = [...new Set(passes.flatMap((p) => p.kept.map((c) => c.job_id)))];
  const chunks = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  await mapLimit(chunks, 4, async (chunk) => {
    const { data, error } = await supabase.from('jobs').select('id, description').in('id', chunk);
    if (error) throw new Error('reading JDs: ' + error.message);
    const jds = new Map((data || []).map((j) => [j.id as string, (j.description as string | null) || '']));
    for (const { s, run, drop, kept } of passes)
      for (const c of kept) {
        const jd = jds.get(c.job_id);
        if (jd === undefined || drop(jdDrop(s, c, jd, home))) continue;
        run.fit++;
        const untold = withDefaults(s).max_years !== null && yearsOf(c, jd) === null;
        if (!items.has(c.id))
          items.set(c.id, {
            user_id: userId,
            search_id: s.id,
            match_id: c.id,
            created_at: new Date(now).toISOString(),
            coverage: coverage(c),
            flags: [...warnings(c, seen, now), ...(untold ? [EXP_NOT_STATED] : [])],
          });
      }
  });

  const added = new Set<string>();
  const rows = [...items.values()];
  for (let i = 0; i < rows.length; i += PAGE) {
    const { data, error } = await supabase
      .from('scout_items')
      .upsert(rows.slice(i, i + PAGE), { onConflict: 'user_id,match_id', ignoreDuplicates: true })
      .select('match_id');
    if (error) throw new Error('adding to the inbox: ' + error.message);
    for (const r of data || []) added.add(r.match_id);
  }
  // The digest speaks of what the inbox shows. What only Preferences hold back is there too, for a higher maximum.
  const { max } = await maxYears(supabase, userId);
  const terms = (c: Match) => list.find((s) => s.id === items.get(c.id)?.search_id)?.terms;
  const shown = open.filter((c) => added.has(c.id) && !overPreferences(c, max, terms(c)));
  if (shown.length) {
    const top = shown.slice(0, 3);
    await supabase.from('ops_events').insert({
      user_id: userId,
      source: 'radar',
      kind: 'scout_digest',
      summary:
        `Recon found ${shown.length} new job${shown.length > 1 ? 's' : ''} for your saved searches: ` +
        top.map((c) => `${c.jobs.title} at ${c.jobs.employer || c.jobs.companies?.name}`).join('; ') +
        (shown.length > top.length ? '; more in the Inbox.' : '.'),
      external_id: 'scout:' + new Date(now).toISOString().slice(0, 16),
      occurred_at: new Date(now).toISOString(),
    });
  }
  return { found: shown.length, runs: passes.map((p) => p.run) };
}

/**
 * One Scout run over every saved search. An account whose reads or writes fail is counted in `failed` and tried again
 * next time. `now` is injectable so tests can move the clock.
 */
export async function runScout(supabase: SupabaseClient, now = Date.now()) {
  const { data, error } = await supabase.from('saved_searches').select('*').order('user_id').limit(5000);
  if (error) {
    if (isSchemaMissing(error))
      return { users: 0, found: 0, failed: 0, searches: [], skipped: 'migration 042 not applied' };
    throw new Error('scout: ' + error.message);
  }
  const all = (data || []) as SavedSearch[];
  const byUser = new Map<string, SavedSearch[]>();
  for (const s of all) byUser.set(s.user_id, [...(byUser.get(s.user_id) || []), s]);
  const rates = all.some((s) => s.pay_floor) ? await usdRates() : null;

  let users = 0;
  let found = 0;
  let failed = 0;
  const searches: SearchRun[] = [];
  for (const [userId, list] of byUser) {
    if (!(await flagFor(supabase, userId, 'scout'))) continue;
    if (!(await canUse(supabase, userId, 'scout')).ok) continue;
    try {
      const r = await scoutAccount(supabase, userId, list, rates, now);
      users++;
      found += r.found;
      searches.push(...r.runs);
    } catch (e) {
      failed++;
      console.error('[RECON] one account failed, tried again next run:', (e as Error).message);
    }
  }
  return { users, found, failed, searches };
}
