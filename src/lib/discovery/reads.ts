/* eslint-disable @typescript-eslint/no-explicit-any */
// What the dashboard reads from match_scores, and how: the Vault and your applications in full, Discovery and your
// alert jobs a page at a time. Kept apart from the route so each read can be tested and timed on its own
// (scripts/perf/run.mts).

import type { SupabaseClient } from '@supabase/supabase-js';
import { ALERT_SOURCE_KEYS, type Cursor } from '@/lib/vault/filters';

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
export const TIERS = [
  BASE + OPS + VERSION + job(' resolved_url,'),
  BASE + OPS + VERSION + job(''),
  BASE + OPS + job(''),
  BASE + job(''),
];
// Discovery lists every match, best first, a page at a time: the first page comes with the dashboard and each
// "more" asks for the next one (?discovery=<cursor>). 500 rows took about 1 s on a slow day (2026-12-13, with the
// index of migration 028); 1,000 in one read took 6.6 s of the 8 s limit without it.
export const DISCOVERY_PAGE = 500;
// Jobs from your own alert emails come in pages of their own (?alerts=<cursor>), so they are listed whatever their
// score: their short cards score lower than full JDs. Each read joins every alert job, whatever its size, so the
// pages are as big as one read allows.
export const ALERTS_PAGE = 1000;

export type Read = { data: any[] | null; error: any; next?: string | null };
export const NOTHING: Promise<Read> = Promise.resolve({ data: [], error: null, next: null });

// One read returns at most this many rows (PostgREST's max-rows on Supabase).
const READ_MAX = 1000;

/**
 * Every row with this status, a page at a time, each page starting after the last id of the one before. Pages were
 * cut with OFFSET until 2026-12-21: page n read and joined the n-1 pages before it again, 157,000 buffers for a
 * Vault of 4,652 jobs. `select` must include `id`. Migration 035 adds the index this order reads straight from.
 * `since` leaves out matches first seen before it.
 */
export async function every(
  supabase: SupabaseClient,
  userId: string,
  select: string,
  status: string,
  since?: string,
): Promise<Read> {
  const rows: any[] = [];
  for (let after: string | null = null; ;) {
    let query = supabase.from('match_scores').select(select).eq('user_id', userId).eq('status', status);
    if (since) query = query.gte('first_seen_at', since);
    if (after) query = query.gt('id', after);
    const { data, error } = await query.order('id').limit(READ_MAX);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < READ_MAX) return { data: rows, error: null };
    after = (data[data.length - 1] as any).id;
  }
}

/** One page of new matches on open jobs, best first, after the cursor (score, then id: the order of 028's index). */
export async function newPage(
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
