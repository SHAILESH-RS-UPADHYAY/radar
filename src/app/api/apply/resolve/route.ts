import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isUuid } from '@/lib/validate';
import { serverError } from '@/lib/api';
import { findEmployerPosting, isBoardUrl } from '@/lib/apply/employer';

export const dynamic = 'force-dynamic';

const Body = z.object({ matchId: z.string().refine(isUuid) });

// POST { matchId } — before ↯ HACK opens a board job (Indeed, LinkedIn, 4dayweek…), find the same role on the
// employer's own Greenhouse / Lever / Ashby board. Found: it is kept as the job's resolved_url, so this and every
// later HACK (and the 6-hour check) use the employer's form. Not found: { url: null } and the board link opens as before.
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Expected { matchId }' }, { status: 400 });

  const supabase = createServerClient();
  const { data: match, error } = await supabase
    .from('match_scores')
    .select('job_id, jobs!inner(title, employer, apply_url, resolved_url, companies!inner(name))')
    .eq('user_id', userId)
    .eq('id', parsed.data.matchId)
    .maybeSingle();
  if (error) return serverError('API /apply/resolve', error);
  if (!match) return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  const job = (Array.isArray(match.jobs) ? match.jobs[0] : match.jobs) as {
    title: string;
    employer: string | null;
    apply_url: string;
    resolved_url: string | null;
    companies: { name: string } | { name: string }[];
  };
  if (job.resolved_url && !isBoardUrl(job.resolved_url)) return NextResponse.json({ url: job.resolved_url });
  if (!isBoardUrl(job.apply_url)) return NextResponse.json({ url: null });

  const company = job.employer || (Array.isArray(job.companies) ? job.companies[0] : job.companies).name;
  const url = await findEmployerPosting(company, job.title);
  if (url) {
    const { error: saveError } = await supabase.from('jobs').update({ resolved_url: url }).eq('id', match.job_id);
    if (saveError) return serverError('API /apply/resolve', saveError);
  }
  return NextResponse.json({ url });
}
