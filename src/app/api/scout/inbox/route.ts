// Scout's Inbox (flag scout, migration 042). GET lists what Scout found and you have not decided (new and later), each
// with the filter that leaves it out today, if any (`out`), and in `yes` the jobs you said Yes to and have not applied
// to (null before migration 049); GET ?yes=1 gives only those, for a page that watches them.
// PATCH { id, status } records Yes / No / Later. Yes puts the job in the Vault as your own save, ready for HACK, and
// queues its tailoring (resume with a fact check, cover letter), which the Recon worker does (lib/scout/yes.ts). A Yes on
// a job whose tailoring failed queues it again; `off` takes a Yes off the list and leaves it in the Vault. Before
// migration 049 Yes waits for the tailoring. Nothing is ever sent from here.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { keyHeader, serverError, bodyOf } from '@/lib/api';
import { isUuid } from '@/lib/validate';
import { NO_KEY } from '@/lib/ai/providers';
import { canAskAi, withAccount } from '@/lib/ai/route';
import { overclockMatch } from '@/lib/autopilot/overclock';
import { guard } from '@/lib/guard';
import { flagOn } from '@/lib/flags';
import { planOf } from '@/lib/plans';
import { saidYes, waiting, type YesItem } from '@/lib/scout/scout';
import { formUrlOf } from '@/lib/apply/form';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const GONE = 'This job is no longer in the inbox: it closed, or you already decided on it or applied.';

/** A yes item as the page needs it: `form_url` is what HACK opens. */
const forPage = ({ match_scores: m, ...item }: YesItem) => {
  const { external_id, apply_url, resolved_url, ...job } = m.jobs;
  const form_url = formUrlOf({ external_id, apply_url, resolved_url, companies: job.companies });
  return { ...item, out: null, match_scores: { ...m, jobs: { ...job, form_url, apply_url, resolved_url } } };
};

export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'scout'))) return NextResponse.json({ available: false });
  const [yes, open] = await Promise.all([
    saidYes(supabase, userId),
    req.nextUrl.searchParams.has('yes') ? { items: undefined, error: null } : waiting(supabase, userId),
  ]);
  if (open.error)
    return isSchemaMissing(open.error)
      ? NextResponse.json({ available: false })
      : serverError('API /scout/inbox', open.error);
  if (yes.error) return serverError('API /scout/inbox', yes.error);
  return NextResponse.json({ available: true, items: open.items, yes: yes.items && yes.items.map(forPage) });
}

/** Why this account cannot have a job tailored right now, or null. */
async function noTailoring(supabase: ReturnType<typeof createServerClient>, userId: string) {
  // Same rule as OVERCLOCK: tailoring is on the Overclock plan.
  if (flagOn('plans') && (await planOf(supabase, userId)) === 'free')
    return 'tailoring is on the Overclock plan, ask for it in Settings';
  if (!(await canAskAi(supabase, userId))) return NO_KEY;
  const limited = await guard(userId, 'ai', 30);
  return limited ? ((await limited.json()).error as string) : null;
}

export async function PATCH(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'scout'))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = await bodyOf(req, { id: z.string().max(64), status: z.enum(['yes', 'no', 'later', 'off']) });
  if (!isUuid(body?.id) || !body?.status)
    return NextResponse.json({ error: 'Expected { id, status }' }, { status: 400 });
  const now = new Date().toISOString();
  const mine = (change: Record<string, unknown>) =>
    supabase.from('scout_items').update(change).eq('id', body.id!).eq('user_id', userId);

  if (body.status === 'off') {
    const { error } = await mine({ tailor_state: null, tailor_error: null }).eq('status', 'yes');
    return error ? serverError('API /scout/inbox', error) : NextResponse.json({ ok: true });
  }
  if (body.status !== 'yes') {
    // Only what is still undecided: a page left open must not take back a Yes given in another tab.
    const { data, error } = await mine({ status: body.status, decided_at: now })
      .in('status', ['new', 'later'])
      .select('match_id')
      .maybeSingle();
    if (error) return serverError('API /scout/inbox', error);
    return data ? NextResponse.json({ ok: true }) : NextResponse.json({ error: GONE }, { status: 409 });
  }

  // A page left open can still show a job that closed or was decided meanwhile: no save and no tailoring for it.
  const [open, yes] = await Promise.all([waiting(supabase, userId), saidYes(supabase, userId)]);
  if (open.error || yes.error) return serverError('API /scout/inbox', open.error || yes.error);
  const again = yes.items?.find((i) => i.id === body.id);
  // Pressed twice: it is in work or done already.
  if (again && again.tailor_state !== 'failed') return NextResponse.json({ ok: true, state: again.tailor_state });
  const item = again ?? open.items.find((i) => i.id === body.id);
  if (!item) return NextResponse.json({ error: GONE }, { status: 409 });
  // Your own save, before anything else can fail: no filter of RADAR's takes it out of the Vault again.
  const { error: saveError } = await supabase
    .from('match_scores')
    .update({ status: 'saved', auto_saved: false, status_changed_at: now })
    .eq('user_id', userId)
    .eq('id', item.match_id)
    .in('status', ['new', 'saved']);
  if (saveError) return serverError('API /scout/inbox', saveError);

  // The Yes and the save stay whatever stops the tailoring; the card says why. A job in work or ready is left alone:
  // another tab can have said Yes since the list was read.
  const stopped = await noTailoring(supabase, userId);
  const { error } = await mine({
    status: 'yes',
    decided_at: now,
    tailor_state: stopped ? 'failed' : 'queued',
    tailor_at: now,
    tailor_tries: 0,
    tailor_error: stopped,
  }).or('tailor_state.is.null,tailor_state.eq.failed'); // no select: PostgREST 12 cannot answer one after an `or`
  const headers = keyHeader(stopped === NO_KEY ? 'no_key' : undefined);
  if (!error)
    return NextResponse.json(
      { ok: true, state: stopped ? 'failed' : 'queued', error: stopped ?? undefined },
      { headers },
    );
  if (!isSchemaMissing(error)) return serverError('API /scout/inbox', error);

  // Before migration 049.
  const { error: yesError } = await mine({ status: 'yes', decided_at: now });
  if (yesError) return serverError('API /scout/inbox', yesError);
  const done = (ready: boolean, why?: string) =>
    NextResponse.json({ ok: true, ready, matchId: item.match_id, error: why }, { headers });
  if (stopped) return done(false, stopped);
  try {
    await withAccount(
      supabase,
      userId,
      () => overclockMatch(supabase, userId, item.match_id, { scoreLater: true }),
      'tailor',
    );
    return done(true);
  } catch (e) {
    // INFILTRATE in the Vault can run the tailoring again.
    return done(false, (e as Error).message.slice(0, 200));
  }
}
