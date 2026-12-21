import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { MIGRATION_HINT, parkedToday, todaysQueue } from '@/lib/autopilot/autopilot';
import { setMatchStatus } from '@/lib/vault/vault';
import { tokenUser } from '@/lib/shani-token';
import { isUuid } from '@/lib/validate';
import { serverError, bodyOf } from '@/lib/api';
import { z } from 'zod';

// Shani's door into RADAR: one person's data, through a personal token (src/lib/shani-token.ts), never the
// service-role key on the laptop. Reads, plus moving matches the same way the Vault does. No applying from here.

export const dynamic = 'force-dynamic';

const STATUSES = ['new', 'saved', 'applied', 'dismissed'] as const;
type Status = (typeof STATUSES)[number];
const JOB = 'title, employer, location, apply_url, companies(name)';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const int = (v: string | null, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(v || '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

// GET ?view=matches&min=70&status=new&limit=10 — matches, best first (status empty: all but dismissed)
// GET ?view=queue  — today's ZERO-DAY queue (not built here; RADAR builds it)
// GET ?view=parked — today's jobs left to you (NEEDS YOU)
// GET ?view=ops    — your applications and their C2 · OPS stage
// GET ?view=job&id=<job id> — one job you have a match on, with its description
export async function GET(req: NextRequest) {
  const userId = tokenUser(req.headers.get('authorization'));
  if (!userId) return fail('Unauthorized', 401);
  const p = req.nextUrl.searchParams;
  const supabase = createServerClient();
  try {
    const view = p.get('view') || 'matches';
    if (view === 'queue') {
      const today = await todaysQueue(supabase, userId, false);
      return today ? NextResponse.json(today) : fail(MIGRATION_HINT, 503);
    }
    if (view === 'parked') {
      const parked = await parkedToday(supabase, userId);
      return NextResponse.json({ parked: parked ?? [], ready: parked !== null });
    }
    if (view === 'ops') {
      const { data, error } = await supabase
        .from('match_scores')
        .select(`id, score, stage, stage_changed_at, notes, status_changed_at, jobs!inner(${JOB})`)
        .eq('user_id', userId)
        .eq('status', 'applied')
        .order('status_changed_at', { ascending: false })
        .limit(int(p.get('limit'), 50, 1, 200));
      if (isSchemaMissing(error)) return fail('C2 · OPS needs migration 005.', 503);
      if (error) return serverError('API /shani ops', error);
      return NextResponse.json({ applications: data || [] });
    }
    if (view === 'job') {
      const id = p.get('id');
      if (!isUuid(id)) return fail('Expected ?id=<job id>', 400);
      const { data, error } = await supabase
        .from('match_scores')
        .select(`id, score, status, jobs!inner(id, description, ${JOB})`)
        .eq('user_id', userId)
        .eq('job_id', id)
        .maybeSingle();
      if (error) return serverError('API /shani job', error);
      return data ? NextResponse.json(data) : fail('No match on that job', 404);
    }
    if (view !== 'matches') return fail('view: matches | queue | parked | ops | job', 400);
    const status = p.get('status') || '';
    if (status && !STATUSES.includes(status as Status)) return fail('status: ' + STATUSES.join(' | '), 400);
    let q = supabase
      .from('match_scores')
      .select(`id, job_id, score, status, reasoning, missing_skills, jobs!inner(${JOB}, is_active)`)
      .eq('user_id', userId)
      .eq('jobs.is_active', true)
      .gte('score', int(p.get('min'), 70, 0, 100))
      .order('score', { ascending: false })
      .limit(int(p.get('limit'), 10, 1, 50));
    q = status ? q.eq('status', status) : q.neq('status', 'dismissed');
    const { data, error } = await q;
    if (error) return serverError('API /shani matches', error);
    return NextResponse.json({ matches: data || [] });
  } catch (err) {
    return serverError('API /shani', err);
  }
}

// PATCH { ids: match ids, status } — the same move as the Vault, between Discovery, the Vault and dismissed. Never to
// or from applied: a job is logged as applied only when its form went out, and an application's stage stays.
const MOVES = ['new', 'saved', 'dismissed'] as const;
export async function PATCH(req: NextRequest) {
  const userId = tokenUser(req.headers.get('authorization'));
  if (!userId) return fail('Unauthorized', 401);
  const body = await bodyOf(req, { ids: z.array(z.string().max(64)).max(50), status: z.string().max(40) });
  const ids = Array.isArray(body?.ids) ? body.ids.filter(isUuid).slice(0, 50) : [];
  const status = body?.status as (typeof MOVES)[number];
  if (!ids.length || !MOVES.includes(status))
    return fail('Expected { ids: string[], status: new|saved|dismissed }', 400);
  const supabase = createServerClient();
  const { data: rows, error: readError } = await supabase
    .from('match_scores')
    .select('id, status')
    .eq('user_id', userId)
    .in('id', ids);
  if (readError) return serverError('API /shani PATCH', readError);
  const movable = (rows || []).filter((r) => r.status !== 'applied').map((r) => r.id as string);
  if (!movable.length) return NextResponse.json({ updated: 0 });
  const { updated, error } = await setMatchStatus(supabase, userId, movable, status);
  if (error) return serverError('API /shani PATCH', error);
  return NextResponse.json({ updated });
}
