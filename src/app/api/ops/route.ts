import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { isUuid } from '@/lib/validate';
import { STAGES, type Stage } from '@/types';
import { serverError, bodyOf } from '@/lib/api';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const MAX_NOTES = 2000;

// The posting behind an application RADAR read from Gmail: a mail gives a company and at most a role.
const Details = z.object({
  url: z.url({ protocol: /^https$/ }).max(2000),
  title: z.string().trim().min(1).max(300),
  company: z.string().trim().min(1).max(200),
  location: z.string().trim().max(200).optional(),
  description: z.string().trim().max(20000).optional(),
});

// PATCH { id, job: { url, title, company, location?, description? } } — fill in an application opened from your mail.
// Only a job made from your own mail ('mail:' ids hold your user id): every other job row is shared.
async function fillDetails(userId: string, id: string, input: unknown) {
  const parsed = Details.safeParse(input);
  if (!parsed.success)
    return NextResponse.json(
      { error: 'job must be { url (https), title, company, location?, description? }' },
      { status: 400 },
    );
  const supabase = createServerClient();
  const { data: match, error } = await supabase
    .from('match_scores')
    .select('job_id')
    .eq('user_id', userId)
    .eq('id', id)
    .eq('status', 'applied')
    .maybeSingle();
  if (error) return serverError('API /ops', error);
  if (!match) return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  const { data: job, error: jobError } = await supabase
    .from('jobs')
    .select('external_id')
    .eq('id', match.job_id)
    .maybeSingle();
  if (jobError) return serverError('API /ops', jobError);
  if (!job?.external_id?.startsWith('mail:'))
    return NextResponse.json({ error: 'Only an application read from Gmail can be filled in' }, { status: 409 });

  const { url, company, ...rest } = parsed.data;
  const { error: saveError } = await supabase
    .from('jobs')
    .update({ ...rest, employer: company, apply_url: url })
    .eq('id', match.job_id);
  if (saveError) return serverError('API /ops', saveError);
  return NextResponse.json({ id, filled: true });
}

// PATCH { id, stage?, notes? } — move an application through C2 · OPS or annotate it.
export async function PATCH(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await bodyOf(req, { id: z.string().max(64), stage: z.string().max(40), notes: z.string().max(20000) });
  if (!body || !isUuid(body.id))
    return NextResponse.json({ error: 'Expected { id, stage?, notes? }' }, { status: 400 });

  if (body.job !== undefined) return fillDetails(userId, body.id, body.job);

  const update: Record<string, unknown> = {};
  if (body.stage !== undefined) {
    if (!STAGES.includes(body.stage as Stage)) {
      return NextResponse.json({ error: 'stage must be one of ' + STAGES.join(', ') }, { status: 400 });
    }
    update.stage = body.stage;
    update.stage_changed_at = new Date().toISOString();
  }
  if (body.notes !== undefined) {
    if (typeof body.notes !== 'string') return NextResponse.json({ error: 'notes must be text' }, { status: 400 });
    update.notes = body.notes.trim().slice(0, MAX_NOTES) || null;
  }
  if (!Object.keys(update).length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });

  const { data, error } = await createServerClient()
    .from('match_scores')
    .update(update)
    .eq('user_id', userId)
    .eq('id', body.id)
    .eq('status', 'applied')
    .select('id, stage, stage_changed_at, notes')
    .maybeSingle();

  if (isSchemaMissing(error)) {
    return NextResponse.json(
      { error: 'C2 · OPS needs migration 005. Run supabase/migrations/005_sources_ops_overclock.sql.' },
      { status: 503 },
    );
  }
  if (error) return serverError('API /ops', error);
  if (!data) return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  return NextResponse.json(data);
}
