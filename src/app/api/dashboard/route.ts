/* eslint-disable @typescript-eslint/no-explicit-any */

import { mapLimit } from '@/lib/scraper/utils';
import { NextResponse, type NextRequest } from 'next/server';
import { auth, currentUser } from '@clerk/nextjs/server';
import { claimLegacyProfile } from '@/lib/auth/legacy-claim';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import type { OpsEvent } from '@/components/dashboard/types';
import { applicationFormUrl, atsFromUrl } from '@/lib/apply/form';
import { ALERT_SOURCE_KEYS, capCompany, parseCursor, type Cursor } from '@/lib/vault/filters';
import { alertOwnership } from '@/lib/integrations/alert-owner';
import { appliedTo, MAIL_JOB_URL, type Applied } from '@/lib/apply/applied';
import { PER_COMPANY, isOpenApplication } from '@/types';
import { serverError } from '@/lib/api';
import { abroadOffer, type AbroadOffer } from '@/lib/geo/sponsorship';
import { abroadPlace, ageDays, bucket, citizensOnly, HIDDEN_BY, type HiddenBy } from '@/lib/discovery/filters';

export const dynamic = 'force-dynamic';

const NO_ATS = { provider: null, identifier: null, externalId: '' };

const job = (extra: string) => `
  jobs!inner (
    id, external_id, title, location, work_type, skills, apply_url, department, employer, posted_at, is_active,
    experience_required, salary_min, salary_max, salary_currency, salary_period,${extra}
    companies!inner ( name, category, ats_provider, ats_identifier )
  )`;
const BASE =
  'id, score, reasoning, matching_skills, missing_skills, section, status, auto_saved, status_changed_at, first_seen_at,';
const OPS = ' stage, stage_changed_at, applied_at, notes,';
const VERSION = ' resume_version_id,';
// Newest schema first: 012 (where board links lead), 006 (resume versions), 005 (C2 · OPS). Each tier drops what a
// database without that migration does not have yet, so the dashboard works at every step.
const TIERS = [
  BASE + OPS + VERSION + job(' resolved_url,'),
  BASE + OPS + VERSION + job(''),
  BASE + OPS + job(''),
  BASE + job(''),
];
// Discovery lists every match, best first, a page at a time: the first page comes with the dashboard and each
// "more" asks for the next one (?discovery=<cursor>). 500 rows took about 1 s on a slow day (2026-12-13, with the
// index of migration 028); 1,000 in one read took 6.6 s of the 8 s limit without it.
const DISCOVERY_PAGE = 500;
// Jobs from your own alert emails come in pages of their own (?alerts=<cursor>), so they are listed whatever their
// score: their short cards score lower than full JDs. Each read joins every alert job, whatever its size, so the
// pages are as big as one read allows.
const ALERTS_PAGE = 1000;

// Applications per ops_events read: their ids go in the request URL.
const OPS_IDS = 100;

type Read = { data: any[] | null; error: any; next?: string | null };
const NOTHING: Promise<Read> = Promise.resolve({ data: [], error: null, next: null });

/** Every row with this status, a page at a time (one read returns at most 1000 rows). */
async function every(supabase: SupabaseClient, userId: string, select: string, status: string): Promise<Read> {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('match_scores')
      .select(select)
      .eq('user_id', userId)
      .eq('status', status)
      .order('id')
      .range(from, from + 999);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < 1000) return { data: rows, error: null };
  }
}

/** One page of new matches on open jobs, best first, after the cursor (score, then id: the order of 028's index). */
async function newPage(
  supabase: SupabaseClient,
  userId: string,
  select: string,
  alerts: boolean,
  after: Cursor | null,
): Promise<Read> {
  const size = alerts ? ALERTS_PAGE : DISCOVERY_PAGE;
  let query = supabase
    .from('match_scores')
    .select(select)
    .eq('user_id', userId)
    .eq('status', 'new')
    .eq('jobs.is_active', true);
  query = alerts
    ? query.in('jobs.companies.ats_provider', ALERT_SOURCE_KEYS)
    : query.not('jobs.companies.ats_provider', 'in', `(${ALERT_SOURCE_KEYS.join(',')})`);
  // The score bound lets the index start at the cursor; the second filter drops the rows of that score already read.
  if (after) query = query.lte('score', after.score).or(`score.lt.${after.score},id.lt.${after.id}`);
  const { data, error } = await query
    .order('score', { ascending: false })
    .order('id', { ascending: false })
    .limit(size);
  const rows = (data || []) as any[];
  const last = rows[rows.length - 1];
  return { data: rows, error, next: rows.length === size ? last.score + '_' + last.id : null };
}

/**
 * Vault + applied: everything, even if the posting has since closed. Read apart: in one list by score, a low bar's
 * thousands of Vault jobs pushed your lower-scored applications out of C2 · OPS (405 applied showed as ~140, Dec 2026).
 * Discovery and your alerts: the first page of each, or with `after` the next page of the ones asked for (your
 * applications are read then too: a role you applied to is never listed again).
 */
function load(
  supabase: SupabaseClient,
  userId: string,
  select: string,
  after: { discovery: Cursor | null; alerts: Cursor | null } | null,
) {
  return Promise.all([
    Promise.all([
      after ? NOTHING : every(supabase, userId, select, 'saved'),
      every(supabase, userId, select, 'applied'),
    ]).then(([saved, applied]) => ({
      data: [...(saved.data || []), ...(applied.data || [])],
      error: saved.error || applied.error,
    })),
    after && !after.discovery ? NOTHING : newPage(supabase, userId, select, false, after?.discovery ?? null),
    after && !after.alerts ? NOTHING : newPage(supabase, userId, select, true, after?.alerts ?? null),
  ]);
}

export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // ?discovery=<cursor>&alerts=<cursor>: only the next page of those lists (LOAD MORE). A list left out is not read.
  const params = req.nextUrl.searchParams;
  const after =
    params.has('discovery') || params.has('alerts')
      ? { discovery: parseCursor(params.get('discovery')), alerts: parseCursor(params.get('alerts')) }
      : null;
  if (after && !after.discovery && !after.alerts)
    return NextResponse.json({ error: 'Unknown place in the list' }, { status: 400 });

  const supabase = createServerClient();
  // First production sign-in (no profile yet): take over the old dev profile with the same verified email, if any,
  // before anything is read. Costs one indexed lookup per load.
  const { data: hasRow, error: rowError } = await supabase
    .from('user_profiles')
    .select('id')
    .eq('id', userId)
    .maybeSingle();
  if (!hasRow && !rowError) {
    const me = await currentUser();
    if (me) await claimLegacyProfile(supabase, me);
  }
  // Query builders are lazy; .then() starts this one now so it runs alongside the match queries.
  const profile = supabase
    .from('user_profiles')
    .select('vault_min_score, auto_vault, last_matched_at, location, experience_years, is_fresher')
    .eq('id', userId)
    .maybeSingle()
    .then((r) => r);

  const ageSetting = supabase
    .from('user_profiles')
    .select('posting_max_age_days')
    .eq('id', userId)
    .maybeSingle()
    .then((r) => r);
  const ownsPromise = alertOwnership(supabase, userId);
  let tier = 0;
  let [tracked, discovery, alerts] = await load(supabase, userId, TIERS[tier], after);
  while ((isSchemaMissing(tracked.error) || isSchemaMissing(discovery.error)) && tier < TIERS.length - 1) {
    tier += 1;
    [tracked, discovery, alerts] = await load(supabase, userId, TIERS[tier], after);
  }
  const versionsReady = tier <= 1;
  const opsReady = tier <= 2;

  const error = tracked.error || discovery.error || alerts.error;
  if (error) {
    console.error('[DASHBOARD] Error:', error);
    return serverError('API /dashboard', error);
  }

  // Your open applications per employer (a rejection frees its slot): RADAR's own saves leave the Vault at two.
  const nameOf = (m: any) =>
    capCompany(m.jobs.companies.ats_provider, m.jobs.id, m.jobs.employer || m.jobs.companies.name);
  const appliedRows = ((tracked.data || []) as any[]).filter((m) => m.status === 'applied');
  const applications = new Map<string, number>();
  for (const m of appliedRows.filter((a) => isOpenApplication(a.stage)))
    applications.set(nameOf(m), (applications.get(nameOf(m)) || 0) + 1);
  // A role you applied to is never a new signal: listed again by another source, applied to on another site (Gmail),
  // or rejected since (see appliedTo).
  const employerOf = (m: any): string =>
    m.jobs.companies.ats_provider === 'micro1' ? 'micro1:' + m.jobs.id : m.jobs.employer || m.jobs.companies.name;
  const appliedList: Applied[] = appliedRows.map((m) => ({
    company: employerOf(m),
    title: m.jobs.title,
    gmail: m.jobs.apply_url === MAIL_JOB_URL,
    stage: m.stage,
  }));
  const repeated = new Set<string>();
  const repeats = (m: any) => !!appliedTo(appliedList, employerOf(m), m.jobs.title) && !!repeated.add(m.id);
  const me = (await profile).data;
  const years = me?.is_fresher ? 0 : (me?.experience_years ?? 99);
  // The posting age window is a setting (migration 031); without the column it is the default, 14 days.
  const { data: age } = await ageSetting;
  const maxAgeDays = ageDays(age?.posting_max_age_days);
  const hidden = Object.fromEntries(HIDDEN_BY.map((k) => [k, 0])) as Record<HiddenBy, number>;
  const offers = new Map<string, AbroadOffer | null>();
  const maybe = new Map<string, string>();
  const barred = new Set<string>();
  const rules = {
    years,
    yearsSet: !!me && (me.is_fresher || me.experience_years != null),
    maxAgeMs: maxAgeDays * 86_400_000,
    now: Date.now(),
    repeats,
    offers,
    barred,
  };
  /** Kept in the main feed or MAYBE; a hidden match is counted under the filter that hid it. */
  const fresh = (m: any) => {
    const b = bucket(m, rules);
    if (b.to === 'main') return true;
    if (b.to === 'maybe') return !!maybe.set(m.id, b.reason);
    hidden[b.to] += 1;
    return false;
  };
  // Alert jobs are shown only to the account whose inbox they came from (see alert-owner.ts).
  const owns = await ownsPromise;
  const fromAlerts = (m: any) => ALERT_SOURCE_KEYS.includes(m.jobs.companies.ats_provider);
  const candidates = new Map<string, any>();
  for (const m of [...((discovery.data || []) as any[]), ...((alerts.data || []) as any[])])
    if (!fromAlerts(m) || owns(m.jobs.external_id)) candidates.set(m.id, m);
  // Every candidate goes to the page. It holds each company to its share (PER_COMPANY) over all it has loaded, and
  // lists the rest under "more from this company": nothing is left out here.
  // A job abroad stays in the feed when its JD offers a visa or relocation (owner, 2026-12-20): read only those JDs.
  const abroadIds = [
    ...new Set(
      [...candidates.values(), ...((after ? [] : tracked.data) || [])]
        .filter((m: any) => m.status !== 'applied' && abroadPlace(m.jobs.location, m.jobs.work_type))
        .map((m: any) => m.jobs.id as string),
    ),
  ];
  const chunks = Array.from({ length: Math.ceil(abroadIds.length / 100) }, (_, i) =>
    abroadIds.slice(i * 100, i * 100 + 100),
  );
  // ponytail: JDs read on every load, 4 reads at a time; store the offer per job at scrape time if this gets slow.
  await mapLimit(chunks, 4, async (ids) => {
    const { data, error: jdError } = await supabase.from('jobs').select('id, description, location').in('id', ids);
    if (jdError) console.error('[DASHBOARD] reading JDs of jobs abroad failed:', jdError.message);
    for (const j of data || []) {
      offers.set(j.id, abroadOffer(`${j.location || ''}\n${j.description || ''}`));
      // ponytail: read with the JDs of jobs abroad only; a remote job with no country named is not checked.
      if (citizensOnly(j.description || '')) barred.add(j.id);
    }
  });
  const shown = [...candidates.values()].filter(fresh);

  // RADAR's own saves leave the Vault once the company has its two open applications; your own saves stay.
  const capped = (m: any) => m.status === 'saved' && m.auto_saved && (applications.get(nameOf(m)) || 0) >= PER_COMPANY;
  const tracking = after ? [] : ((tracked.data || []) as any[]).filter((m) => fresh(m) && !capped(m));
  const more = { discovery: discovery.next ?? null, alerts: alerts.next ?? null };
  // One card per role: the same job listed twice (two alert emails, Adzuna's three links to one MicroStrategy role, a
  // saved row and a new one) showed twice in the Vault. A saved row wins, then the higher score. Applications all stay.
  const roleKey = (m: any) =>
    [nameOf(m), m.jobs.title, m.jobs.location]
      .map((s) =>
        String(s || '')
          .trim()
          .toLowerCase(),
      )
      .join('|');
  const best = new Map<string, any>();
  for (const m of [...tracking, ...shown]) {
    if (m.status === 'applied') continue;
    const had = best.get(roleKey(m));
    const saved = (x: any) => (x.status === 'saved' ? 1 : 0);
    if (!had || saved(m) > saved(had) || (saved(m) === saved(had) && m.score > had.score)) best.set(roleKey(m), m);
  }
  const once = [...tracking, ...shown].filter((m) => m.status === 'applied' || best.get(roleKey(m)) === m);
  // A blank employer ("" or spaces from an alert email) showed an empty name: the company, else the link's site.
  const companyName = (m: any) => {
    const named = [m.jobs.employer, m.jobs.companies.name].map((n) => String(n || '').trim()).find(Boolean);
    if (named) return named;
    try {
      return new URL(m.jobs.apply_url).hostname.replace(/^(www|jobs|careers)\./, '');
    } catch {
      return 'Unknown company';
    }
  };
  const formatted = once.map((m: any) => ({
    id: m.id,
    score: m.score,
    reasoning: m.reasoning,
    matching_skills: m.matching_skills || [],
    missing_skills: m.missing_skills || [],
    section: m.section,
    status: m.status,
    auto_saved: m.auto_saved,
    status_changed_at: m.status_changed_at,
    first_seen_at: m.first_seen_at,
    stage: m.stage ?? (m.status === 'applied' ? 'applied' : null),
    stage_changed_at: m.stage_changed_at ?? null,
    applied_at: m.applied_at ?? (m.status === 'applied' ? m.status_changed_at : null),
    notes: m.notes ?? null,
    maybe: maybe.get(m.id) ?? null,
    resume_version_id: m.resume_version_id ?? null,
    last_event: null as OpsEvent | null,
    events: [] as OpsEvent[],
    job: {
      id: m.jobs.id,
      title: m.jobs.title,
      location: m.jobs.location,
      work_type: m.jobs.work_type,
      skills: m.jobs.skills || [],
      apply_url: m.jobs.apply_url,
      // A board job whose employer page RADAR learned opens there directly (and as that ATS's form when it is one).
      form_url: m.jobs.resolved_url
        ? applicationFormUrl(atsFromUrl(m.jobs.resolved_url) ?? { ...NO_ATS, applyUrl: m.jobs.resolved_url })
        : applicationFormUrl({
            provider: m.jobs.companies.ats_provider,
            identifier: m.jobs.companies.ats_identifier,
            externalId: m.jobs.external_id,
            applyUrl: m.jobs.apply_url,
          }),
      resolved_url: m.jobs.resolved_url ?? null,
      department: m.jobs.department,
      posted_at: m.jobs.posted_at,
      is_active: m.jobs.is_active,
      experience_required: m.jobs.experience_required,
      salary_min: m.jobs.salary_min,
      salary_max: m.jobs.salary_max,
      salary_currency: m.jobs.salary_currency,
      salary_period: m.jobs.salary_period ?? null,
      offer: offers.get(m.jobs.id) ?? null,
      company: {
        name: companyName(m),
        source: String(m.jobs.employer || '').trim() ? m.jobs.companies.name : null,
        category: m.jobs.companies.category,
        provider: m.jobs.companies.ats_provider,
      },
    },
  }));

  const tooSenior = hidden.tooSenior;
  if (after) return NextResponse.json({ matches: formatted, more, tooSenior, alreadyApplied: repeated.size, hidden });

  // Recruiter replies and RADAR events per application, newest first (five each). The table arrives with migration 006.
  const applied = formatted.filter((m) => m.status === 'applied');
  if (versionsReady && applied.length) {
    // The ids go in the URL: 562 of them (21 KB) hung for 18 s and failed (2026-12-13), so they go 100 at a time.
    const ids = applied.map((m) => m.id);
    const chunks = Array.from({ length: Math.ceil(ids.length / OPS_IDS) }, (_, i) =>
      ids.slice(i * OPS_IDS, (i + 1) * OPS_IDS),
    );
    const [reads, { data: inbox }] = await Promise.all([
      Promise.all(
        chunks.map((chunk) =>
          supabase
            .from('ops_events')
            .select('match_id, source, kind, summary, occurred_at, external_id')
            .eq('user_id', userId)
            .in('match_id', chunk)
            .order('occurred_at', { ascending: false })
            .limit(1000),
        ),
      ),
      supabase.from('gmail_links').select('email').eq('user_id', userId).maybeSingle(),
    ]);
    const failed = reads.find((r) => r.error);
    if (failed) console.error('[DASHBOARD] ops_events read failed:', failed.error);
    const events = reads.flatMap((r) => r.data || []);
    // A reply read from Gmail links to the message itself, in the inbox it came from.
    const mailUrl = (id: string) =>
      'https://mail.google.com/mail/u/?authuser=' + encodeURIComponent(inbox?.email || '') + '#all/' + id;
    const recent = new Map<string, OpsEvent[]>();
    for (const { match_id, external_id, ...e } of events || []) {
      const list = recent.get(match_id) ?? [];
      if (list.length < 5) list.push({ ...e, url: e.source === 'gmail' && external_id ? mailUrl(external_id) : null });
      recent.set(match_id, list);
    }
    for (const m of applied) {
      m.events = recent.get(m.id) ?? [];
      m.last_event = m.events[0] ?? null;
    }
  }

  // Last finished run of the automatic loop, so the dashboard can say when jobs were last refreshed.
  const { data: lastRun } = await supabase
    .from('pipeline_runs')
    .select('finished_at')
    .not('finished_at', 'is', null)
    .order('finished_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: settings, error: profileError } = await profile;
  return NextResponse.json({
    // No profile row = onboarding never finished: the page sends you there instead of scanning. A lookup that
    // failed says nothing (null): sending you to onboarding then would make you redo a profile you have.
    hasProfile: profileError ? null : !!settings,
    pipelineRunAt: lastRun?.finished_at ?? null,
    matches: formatted,
    total: formatted.length,
    /** Where Discovery and your alerts continue (null: nothing more), for ?discovery= and ?alerts=. */
    more,
    /** Roles hidden for asking more years than Preferences say (each counted once per list it was checked in). */
    tooSenior,
    /** Roles hidden because you applied to them already (any listing, Gmail included). */
    alreadyApplied: repeated.size,
    /** Matches each Discovery filter held back on the pages read (see src/lib/discovery/filters.ts). */
    hidden,
    maxAgeDays,
    years: me?.is_fresher ? 0 : (me?.experience_years ?? null),
    opsReady,
    versionsReady,
    settings: settings || { vault_min_score: 80, auto_vault: true, last_matched_at: null, location: null },
  });
}
