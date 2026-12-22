import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { isUuid } from '@/lib/validate';
import { aiEngine, TailorError } from '@/lib/ai/tailor';
import { overclockMatch, OverclockError } from '@/lib/autopilot/overclock';
import { guard } from '@/lib/guard';
import { z } from 'zod';
import { bodyOf } from '@/lib/api';
import { withAccount } from '@/lib/ai/route';
import { flagOn } from '@/lib/flags';
import { planOf } from '@/lib/plans';

// One tailoring call can take a minute or more on a long resume.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

// GET — the user's tailored resumes (scores and the job, no content), for the OVERCLOCK tab and its archive.
export async function GET() {
  const { userId } = await auth();
  if (!userId) return fail('Unauthorized', 401);
  const supabase = createServerClient();
  const [{ data, error }, engine] = await Promise.all([
    supabase
      .from('tailored_resumes')
      .select('id, job_id, base_score, projected_score, created_at, jobs(title, employer, companies(name))')
      .eq('user_id', userId),
    // Which AI writes the next tailoring, for the OVERCLOCK tab: your own first key, else RADAR's.
    withAccount(supabase, userId, async () => aiEngine(), 'tailor'),
  ]);
  if (isSchemaMissing(error)) return NextResponse.json({ ready: false, items: [], engine });
  if (error) return fail(error.message, 500);
  return NextResponse.json({ ready: true, items: data || [], engine });
}

// POST { matchId, force? } — tailor the resume for that match's job (cached per job unless force).
async function handlePost(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return fail('Unauthorized', 401);
  const body = await bodyOf(req, { matchId: z.string().max(64), force: z.boolean() });
  if (!body || !isUuid(body.matchId)) return fail('Expected { matchId }', 400);
  // OVERCLOCK tailoring is on the Overclock plan (plans flag); the free plan gets the score and form answers.
  // Checked before the meter, so a refused try costs nothing.
  if (flagOn('plans') && (await planOf(createServerClient(), userId)) === 'free')
    return fail('OVERCLOCK tailoring is on the Overclock plan. Ask for it in Settings.', 403);
  const limited = await guard(userId, 'ai');
  if (limited) return limited;

  try {
    const { view, movedToVault } = await overclockMatch(createServerClient(), userId, body.matchId, {
      force: body.force === true,
    });
    return NextResponse.json({ ...view, movedToVault });
  } catch (err) {
    if (err instanceof OverclockError || err instanceof TailorError) return fail(err.message, err.status);
    console.error('[OVERCLOCK]', err);
    return fail(err instanceof Error ? err.message : String(err), 500);
  }
}

// Each AI call inside runs on this account's own key (byo_keys flag; route.ts).
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return handlePost(req);
  return withAccount(createServerClient(), userId, () => handlePost(req), 'tailor');
}
