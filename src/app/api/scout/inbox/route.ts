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
  // Your own save, before anything else can fail: no filter of RADAR's takes it out of the Vault again.
  const { error: saveError } = await supabase
    .from('match_scores')
    .update({ status: 'saved', auto_saved: false, status_changed_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', item.match_id)
    .neq('status', 'applied');
  if (saveError) return serverError('API /scout/inbox', saveError);

  // Same rule as OVERCLOCK: tailoring is on the Overclock plan.
  if (flagOn('plans') && (await planOf(supabase, userId)) === 'free')
    return NextResponse.json({
      ok: true,
      ready: false,
      matchId: item.match_id,
      error: 'tailoring is on the Overclock plan, ask for it in Settings',
    });
  const limited = await guard(userId, 'ai', 6);
  if (limited) return limited;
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
