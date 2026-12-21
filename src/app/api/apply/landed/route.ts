import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isUuid } from '@/lib/validate';
import { atsFromUrl } from '@/lib/apply/form';
import { BOARD_PROVIDERS } from '@/types';
import { serverError } from '@/lib/api';
import { companyKey } from '@/lib/scraper/utils';

export const dynamic = 'force-dynamic';

const Body = z.object({
  matchId: z.string().refine(isUuid),
  url: z.string().url().max(2000),
});

// The boards whose links pass through to the employer: their own page is never where you apply.
const PASS_THROUGH =
  /(^|\.)(adzuna\.[a-z.]+|jooble\.org|arbeitnow\.com|himalayas\.app|jobicy\.com|4dayweek\.io|themuse\.com|remoteok\.com|remotive\.com|weworkremotely\.com|workingnomads\.com|hasjob\.co)$/i;

// POST { matchId, url } — the extension followed a job board's link (Adzuna, Jooble) to the employer's page in your
// own browser. RADAR keeps where the job really applies: the next ↯ HACK opens that page directly (and reads its form
// ahead when it is an ATS), and the 6-hour check looks at the employer's page instead of the board's.
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Expected { matchId, url }' }, { status: 400 });
  const url = new URL(parsed.data.url);
  if (url.protocol !== 'https:' || PASS_THROUGH.test(url.hostname))
    return NextResponse.json({ error: 'Not an employer page' }, { status: 400 });
  url.hash = '';

  const supabase = createServerClient();
  const { data: match, error } = await supabase
    .from('match_scores')
    .select('job_id, jobs!inner(employer, resolved_url, companies!inner(ats_provider, name))')
    .eq('user_id', userId)
    .eq('id', parsed.data.matchId)
    .maybeSingle();
  if (error) return serverError('API /apply/landed', error);
  if (!match) return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  type Co = { ats_provider: string; name: string };
  const job = (Array.isArray(match.jobs) ? match.jobs[0] : match.jobs) as {
    employer: string | null;
    resolved_url: string | null;
    companies: Co | Co[];
  };
  const company = Array.isArray(job.companies) ? job.companies[0] : job.companies;
  const provider = company.ats_provider;
  if (!(BOARD_PROVIDERS as readonly string[]).includes(provider))
    return NextResponse.json({ error: 'Only job-board postings lead elsewhere' }, { status: 400 });

  // jobs is shared by every account: only a link to a real ATS board is kept for everyone. Any other page is used
  // for this tab and not saved, so one account can never send the others to a page of its choosing.
  // Kept only when no link is saved yet and the board is the employer's own (its slug names the employer): any
  // other board, even a real Greenhouse one, could be someone else's form collecting everyone's details.
  const ref = atsFromUrl(url.href);
  const ats = ref?.provider ?? null;
  const ownBoard = (name: string | null | undefined) => {
    const a = companyKey((ref?.identifier ?? '').split('/')[0]);
    const b = companyKey(name || '');
    return a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a));
  };
  const keep = !!ats && !job.resolved_url && (ownBoard(job.employer) || ownBoard(company.name));
  if (keep) {
    const { error: saveError } = await supabase.from('jobs').update({ resolved_url: url.href }).eq('id', match.job_id);
    if (saveError) return serverError('API /apply/landed', saveError);
  }
  return NextResponse.json({ resolvedUrl: url.href, ats, host: url.hostname, saved: keep });
}
