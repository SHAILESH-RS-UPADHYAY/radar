import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isUuid } from '@/lib/validate';
import { setMatchStatus } from '@/lib/vault/vault';
import { serverError, bodyOf } from '@/lib/api';
import { BROUGHT_BACK } from '@/lib/discovery/filters';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const STATUSES = ['new', 'saved', 'applied', 'dismissed'] as const;
type Status = (typeof STATUSES)[number];

// PATCH { ids: string[], status, resumeVersionId?, source? } — move matches between Discovery / Vault / Applied /
// dismissed. resumeVersionId (from RUN) records which tailored resume went out with the application. source 'manual'
// is an application you typed in; every other one was sent or marked in RADAR.
// PATCH { ids, lane: 'main' | 'maybe' }: bring a job from MAYBE to the main feed, or send it back there.
export async function PATCH(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await bodyOf(req, {
    ids: z.array(z.string().max(64)).max(500),
    status: z.string().max(40),
    resumeVersionId: z.string().max(64).nullable(),
    sourceUrl: z.string(), // cut to 500 below: a long success-page URL never costs the "applied" mark
    source: z.string().max(20),
    lane: z.string().max(10),
  });
  const ids = Array.isArray(body?.ids) ? body.ids.filter(isUuid).slice(0, 500) : [];
  if (ids.length && (body?.lane === 'main' || body?.lane === 'maybe')) {
    const toMain = body.lane === 'main';
    const rows = createServerClient()
      .from('match_scores')
      .update({ notes: toMain ? BROUGHT_BACK : null })
      .eq('user_id', userId)
      .eq('status', 'new')
      .in('id', ids);
    // Only its own mark is written over: a note of yours stays.
    const { data, error } = await (toMain ? rows.is('notes', null) : rows.eq('notes', BROUGHT_BACK)).select('id');
    if (error) return serverError('API /vault lane', error);
    return NextResponse.json({ updated: data?.length ?? 0 });
  }
  const status = body?.status as Status;
  if (!ids.length || !STATUSES.includes(status)) {
    return NextResponse.json(
      { error: 'Expected { ids: string[], status: new|saved|applied|dismissed }' },
      { status: 400 },
    );
  }

  const version = isUuid(body?.resumeVersionId) ? body.resumeVersionId : null;
  const source = body?.source === 'manual' ? 'manual' : 'radar';
  const { updated, error } = await setMatchStatus(createServerClient(), userId, ids, status, version, source);
  if (error) return NextResponse.json({ error }, { status: 500 });
  // Where it was sent from (the extension's form tab): kept in the application's notes when they are empty.
  const src =
    typeof body?.sourceUrl === 'string' && /^https?:\/\//.test(body.sourceUrl) ? body.sourceUrl.slice(0, 500) : '';
  if (status === 'applied' && src)
    await createServerClient()
      .from('match_scores')
      .update({ notes: 'Sent from ' + src })
      .eq('user_id', userId)
      .in('id', ids)
      .or(`notes.is.null,notes.eq."${BROUGHT_BACK}"`);
  return NextResponse.json({ updated });
}

// GET — returns the exact stated experience strings read from each saved/applied job's JD,
// extracted with statedExperience(). Lightweight ({ [jobId]: { text, min } }), called
// in the background so the main dashboard payload stays small.
export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const supabase = createServerClient();
  // ?dismissedSince=<ISO>: what you (or RADAR) dismissed since then, so a wrong dismissal can be undone (PATCH → new).
  const since = req.nextUrl.searchParams.get('dismissedSince');
  if (since && !Number.isNaN(Date.parse(since))) {
    const { data, error } = await supabase
      .from('match_scores')
      .select('id, score, status_changed_at, retired_at, notes, jobs!inner(title, employer, companies!inner(name))')
      .eq('user_id', userId)
      .eq('status', 'dismissed')
      .gte('status_changed_at', new Date(since).toISOString())
      .order('status_changed_at', { ascending: false })
      .limit(200);
    if (error) return serverError('API /vault dismissed', error);
    return NextResponse.json({ dismissed: data || [] });
  }
  const { data: rows, error } = await supabase
    .from('match_scores')
    .select('jobs!inner(id, title, experience_required, description)')
    .eq('user_id', userId)
    .in('status', ['saved', 'applied'])
    .limit(1000);

  if (error) {
    console.error('[VAULT] Experience fetch failed:', error.message);
    return serverError('API /vault', error);
  }

  interface JobRow {
    jobs: {
      id: string;
      title: string | null;
      experience_required: string | null;
      description: string | null;
    } | null;
  }

  // Import dynamically or directly from vault-filters
  const { statedExperience } = await import('@/lib/vault/filters');
  const experience: Record<string, { text: string | null; min: number | null }> = {};
  for (const row of (rows as unknown as JobRow[]) || []) {
    const j = row.jobs;
    if (j?.id) {
      experience[j.id] = statedExperience(j.title || '', j.description || '', j.experience_required);
    }
  }

  return NextResponse.json({ experience });
}
