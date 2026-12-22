import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { employerFromPage, findsCompanyId } from '@/lib/apply/adopt';
import { serverError } from '@/lib/api';
import { postingKey, postingKeys } from '@/lib/apply/lane';
import { loadApplied, repeatOf, type Applied } from '@/lib/apply/applied';

export const dynamic = 'force-dynamic';

const Body = z.object({
  url: z.string().url().max(2000),
  title: z.string().max(400).default(''),
  heading: z.string().max(400).default(''),
  siteName: z.string().max(200).default(''),
  text: z.string().max(20000).default(''),
  // Typed by you (C2 · OPS "add applied job"): wins over what the page suggests.
  company: z.string().max(200).default(''),
});

// POST { url, title, heading, siteName, text } — the extension's ↯ RADAR button on a page RADAR did not open: find
// or create the job for that page and your match for it, so the usual HACK flow (answers, fill, "applied" → C2 · OPS,
// Gmail tracking by company) works on it. The job is kept out of Discovery and the Vault: you found it yourself.
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: 'Expected { url, title?, heading?, text? }' }, { status: 400 });
  const page = parsed.data;
  const url = new URL(page.url);
  if (url.protocol !== 'https:') return NextResponse.json({ error: 'Only https pages' }, { status: 400 });
  url.hash = '';

  const supabase = createServerClient();
  let companyId: string;
  try {
    companyId = await findsCompanyId(supabase);
  } catch (err) {
    return serverError('API /apply/adopt', err);
  }

  const employer = page.company.trim() || employerFromPage(url, page.siteName, page.title);
  const title = (page.heading || page.title.split(/\s[|\-–—]\s/)[0] || 'Job at ' + employer).trim().slice(0, 300);
  // Applied already (this posting however it is linked, or the same role at the same company, also when you applied on
  // another site and RADAR read it in Gmail, rejected or not): say so, never twice. FirstWork's Ashby form was sent on
  // 28 Nov and again from this button on 3 Dec.
  let applied: Applied[];
  try {
    applied = await loadApplied(supabase, userId);
  } catch (err) {
    return serverError('API /apply/adopt', err);
  }
  const twin = repeatOf(applied, { title, employer, external_id: '', apply_url: url.href, companies: null });
  if (twin)
    return NextResponse.json({
      matchId: twin.id,
      company: employer,
      title: twin.title,
      appliedAt: twin.applied_at ?? null,
    });

  // A job RADAR already has for this posting: its match is used, so no second record of one job appears.
  const key = postingKey(url.href);
  const id = url.pathname
    .split('/')
    .filter(Boolean)
    .find((p) => /^[0-9a-f-]{8,}$|^\d{5,}$/i.test(p));
  if (key && id) {
    const { data: known } = await supabase
      .from('jobs')
      .select('id, apply_url, resolved_url')
      .or(`apply_url.ilike.%${id}%,resolved_url.ilike.%${id}%`)
      .limit(20);
    const same = (known || []).find((j) => postingKeys(j).includes(key));
    if (same) {
      const { data: had } = await supabase
        .from('match_scores')
        .select('id')
        .eq('user_id', userId)
        .eq('job_id', same.id)
        .maybeSingle();
      const made = had
        ? null
        : await supabase
            .from('match_scores')
            .insert({ user_id: userId, job_id: same.id, score: 0, section: 'recommended', status: 'saved' })
            .select('id')
            .single();
      if (made?.error) return serverError('API /apply/adopt', made.error);
      return NextResponse.json({ matchId: had?.id ?? made!.data.id, company: employer, title });
    }
  }

  const externalId = 'page:' + createHash('sha256').update(url.href).digest('hex').slice(0, 24);
  const { data: job, error: jobError } = await supabase
    .from('jobs')
    .upsert(
      {
        company_id: companyId,
        external_id: externalId,
        title,
        employer,
        description: page.text || null,
        apply_url: url.href,
        is_active: false,
        scraped_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,external_id' },
    )
    .select('id')
    .single();
  if (jobError) return serverError('API /apply/adopt', jobError);

  // An existing match keeps its status: opening a page you already applied from must not undo that.
  const { data: had } = await supabase
    .from('match_scores')
    .select('id')
    .eq('user_id', userId)
    .eq('job_id', job.id)
    .maybeSingle();
  let matchId = had?.id as string | undefined;
  if (!matchId) {
    const { data: match, error } = await supabase
      .from('match_scores')
      .insert({ user_id: userId, job_id: job.id, score: 0, section: 'recommended', status: 'saved' })
      .select('id')
      .single();
    if (error) return serverError('API /apply/adopt', error);
    matchId = match.id;
  }
  return NextResponse.json({ matchId, company: employer, title });
}
