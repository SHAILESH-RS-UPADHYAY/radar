import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isUuid } from '@/lib/validate';
import { serverError } from '@/lib/api';
import { cleanSent } from '@/lib/apply/sent';

export const dynamic = 'force-dynamic';

const Body = z.object({ matchId: z.string().refine(isUuid), answers: z.array(z.unknown()).max(200) });

// POST { matchId, answers: [{ q, a }] } — what an application form held when it was sent (the extension's snapshot,
// taken just before Submit), kept on the application so C2 · OPS can show it. Secrets are dropped again here.
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: 'Expected { matchId, answers: [{ q, a }] }' }, { status: 400 });
  const answers = cleanSent(parsed.data.answers);
  if (!answers.length) return NextResponse.json({ ok: true, kept: 0 });

  const { error } = await createServerClient()
    .from('match_scores')
    .update({ sent_answers: answers })
    .eq('user_id', userId)
    .eq('id', parsed.data.matchId);
  if (error) return serverError('API /apply/sent', error);
  return NextResponse.json({ ok: true, kept: answers.length });
}

// GET ?matchId= — the answers that application sent, or null when RADAR kept no record (sent before 9 Dec 2026).
export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const matchId = req.nextUrl.searchParams.get('matchId') || '';
  if (!isUuid(matchId)) return NextResponse.json({ error: 'Expected ?matchId=' }, { status: 400 });

  const { data, error } = await createServerClient()
    .from('match_scores')
    .select('sent_answers')
    .eq('user_id', userId)
    .eq('id', matchId)
    .maybeSingle();
  if (error) return serverError('API /apply/sent', error);
  if (!data) return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  return NextResponse.json({ answers: data.sent_answers ?? null });
}
