// Settings > My answers (answer_memory flag, migration 041). GET lists your remembered answers (and copies your
// Application Kit's learned answers in, the first time). DELETE ?id= forgets one.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { serverError } from '@/lib/api';
import { cleanKit, isUuid } from '@/lib/validate';
import { importLearned } from '@/lib/apply/answer-bank';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'answer_memory'))) return NextResponse.json({ available: false });
  const list = () =>
    supabase
      .from('answer_bank')
      .select('id, question, answer, field_type, site, times_used, last_used_at, source, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1000);
  let { data, error } = await list();
  if (error)
    return isSchemaMissing(error) ? NextResponse.json({ available: false }) : serverError('API /answers', error);
  if (!data?.length) {
    const { data: p } = await supabase.from('user_profiles').select('application_kit').eq('id', userId).maybeSingle();
    if (await importLearned(supabase, userId, cleanKit(p?.application_kit).learned || {}))
      ({ data, error } = await list());
  }
  return NextResponse.json({ available: true, answers: data || [] });
}

export async function DELETE(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = req.nextUrl.searchParams.get('id');
  if (!isUuid(id)) return NextResponse.json({ error: 'Expected ?id=' }, { status: 400 });
  const { error } = await createServerClient().from('answer_bank').delete().eq('id', id!).eq('user_id', userId);
  if (error) return serverError('API /answers', error);
  await audit(createServerClient(), userId, 'answer.forget', id);
  return NextResponse.json({ ok: true });
}
