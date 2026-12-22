// Scout's Inbox (flag scout, migration 042). GET lists what Scout found and you have not decided (new and later), each
// with the filter that leaves it out today, if any (`out`);
// PATCH { id, status } records Yes / No / Later. Yes puts the job in the Vault as your own save, ready for HACK, and
// tailors its resume and cover letter (OVERCLOCK, with its CV fact check). Nothing is ever sent from here.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { serverError, bodyOf } from '@/lib/api';
import { isUuid } from '@/lib/validate';
import { withAccount } from '@/lib/ai/route';
import { overclockMatch } from '@/lib/autopilot/overclock';
import { guard } from '@/lib/guard';
import { flagOn } from '@/lib/flags';
import { planOf } from '@/lib/plans';
import { waiting } from '@/lib/scout/scout';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'scout'))) return NextResponse.json({ available: false });
  const { items, error } = await waiting(supabase, userId);
  if (error)
    return isSchemaMissing(error) ? NextResponse.json({ available: false }) : serverError('API /scout/inbox', error);
  return NextResponse.json({ available: true, items });
}

export async function PATCH(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'scout'))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = await bodyOf(req, { id: z.string().max(64), status: z.enum(['yes', 'no', 'later']) });
  if (!isUuid(body?.id) || !body?.status)
    return NextResponse.json({ error: 'Expected { id, status }' }, { status: 400 });
  if (body.status === 'yes') {
    // A page left open can still show a job that closed or was decided meanwhile: no save and no tailoring for it.
    const { items, error } = await waiting(supabase, userId);
    if (error) return serverError('API /scout/inbox', error);
    const item = items.find((i) => i.id === body.id);
    if (!item)
      return NextResponse.json(
        { error: 'This job is no longer in the inbox: it closed, or you already decided on it or applied.' },
        { status: 409 },
      );
    // Your own save, before anything else can fail: no filter of RADAR's takes it out of the Vault again.
    const { error: saveError } = await supabase
      .from('match_scores')
      .update({ status: 'saved', auto_saved: false, status_changed_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('id', item.match_id)
      .in('status', ['new', 'saved']);
    if (saveError) return serverError('API /scout/inbox', saveError);
  }
  const { data: item, error } = await supabase
    .from('scout_items')
    .update({ status: body.status, decided_at: new Date().toISOString() })
    .eq('id', body.id!)
    .eq('user_id', userId)
    .select('match_id')
    .maybeSingle();
  if (error) return serverError('API /scout/inbox', error);
  if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (body.status !== 'yes') return NextResponse.json({ ok: true });

  // Same rule as OVERCLOCK: tailoring is on the Overclock plan.
  if (flagOn('plans') && (await planOf(supabase, userId)) === 'free')
    return NextResponse.json({
      ok: true,
      ready: false,
      matchId: item.match_id,
      error: 'tailoring is on the Overclock plan, ask for it in Settings',
    });
  const limited = await guard(userId, 'ai', 6);
  // The job is saved whatever the AI limit says.
  if (limited)
    return NextResponse.json({ ok: true, ready: false, matchId: item.match_id, error: (await limited.json()).error });
  try {
    await withAccount(supabase, userId, () => overclockMatch(supabase, userId, item.match_id), 'tailor');
    return NextResponse.json({ ok: true, ready: true, matchId: item.match_id });
  } catch (e) {
    // The Yes and the save stay; INFILTRATE in the Vault can run the tailoring again.
    return NextResponse.json({
      ok: true,
      ready: false,
      matchId: item.match_id,
      error: (e as Error).message.slice(0, 200),
    });
  }
}
