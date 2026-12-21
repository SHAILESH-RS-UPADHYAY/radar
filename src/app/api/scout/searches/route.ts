// Scout's saved searches (flag scout, migration 042). GET lists yours, POST { name, terms, places, minScore } adds one
// (up to your plan's saved_search count), DELETE ?id= removes one.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { LIMITS, planOf } from '@/lib/plans';
import { flagOn } from '@/lib/flags';
import { serverError, bodyOf } from '@/lib/api';
import { isUuid } from '@/lib/validate';

export const dynamic = 'force-dynamic';

async function gate() {
  const { userId } = await auth();
  if (!userId) return { stop: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'scout')))
    return { stop: NextResponse.json({ available: false }, { status: 404 }) };
  return { userId, supabase };
}

export async function GET() {
  const g = await gate();
  if (g.stop) return g.stop;
  const { data, error } = await g
    .supabase!.from('saved_searches')
    .select('*')
    .eq('user_id', g.userId!)
    .order('created_at');
  if (error)
    return isSchemaMissing(error) ? NextResponse.json({ available: false }) : serverError('API /scout/searches', error);
  return NextResponse.json({ available: true, searches: data });
}

const list = z.array(z.string().trim().min(1).max(60)).max(20);
export async function POST(req: NextRequest) {
  const g = await gate();
  if (g.stop) return g.stop;
  const body = await bodyOf(req, {
    name: z.string().trim().min(1).max(80),
    terms: list,
    places: list,
    minScore: z.number().int().min(0).max(100),
  });
  if (!body?.name)
    return NextResponse.json({ error: 'Expected { name, terms?, places?, minScore? }' }, { status: 400 });
  // Your plan sets how many searches you keep (flag plans); with plans off there is no count.
  const max = flagOn('plans') ? LIMITS[await planOf(g.supabase!, g.userId!)].saved_search : null;
  if (max !== null) {
    const { count } = await g
      .supabase!.from('saved_searches')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', g.userId!);
    if ((count || 0) >= max)
      return NextResponse.json(
        { error: `Your plan keeps ${max} Recon searches. Remove one or ask for Overclock.` },
        { status: 403 },
      );
  }
  const { data, error } = await g
    .supabase!.from('saved_searches')
    .insert({
      user_id: g.userId,
      name: body.name,
      terms: body.terms || [],
      places: body.places || [],
      min_score: body.minScore ?? 60,
    })
    .select()
    .single();
  if (error) return serverError('API /scout/searches', error);
  return NextResponse.json({ search: data });
}

export async function DELETE(req: NextRequest) {
  const g = await gate();
  if (g.stop) return g.stop;
  const id = req.nextUrl.searchParams.get('id');
  if (!isUuid(id)) return NextResponse.json({ error: 'Expected ?id=' }, { status: 400 });
  const { error } = await g.supabase!.from('saved_searches').delete().eq('id', id!).eq('user_id', g.userId!);
  if (error) return serverError('API /scout/searches', error);
  return NextResponse.json({ ok: true });
}
