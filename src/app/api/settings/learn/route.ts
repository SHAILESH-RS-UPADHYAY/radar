import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { cleanKit, JOB_SPECIFIC, learnKey } from '@/lib/validate';
import { serverError, bodyOf } from '@/lib/api';
import { isHiringNote } from '@/lib/apply/note';
import { companyPayKey, FOLLOW_UP, isExpectedPay, kitFacts } from '@/lib/apply/answers';
import { z } from 'zod';
import { optionsHash, rememberAnswer } from '@/lib/apply/answer-bank';
import { forgetOpenQuestion } from '@/lib/apply/open-questions';

export const dynamic = 'force-dynamic';

// POST { question, answer } — remember your answer to a form question RADAR could not answer, so every later form
// that asks it gets your words (Application Kit → learned). Sent by the extension's panel through the RADAR tab.
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await bodyOf(req, {
    question: z.string().max(2000),
    answer: z.string().max(5000),
    // A tab started without a match sends null; an odd shape is dropped, never the answer with it.
    matchId: z.string().max(64).nullish(),
    type: z.enum(['text', 'email', 'tel', 'url', 'textarea', 'select', 'multiselect']).optional().catch(undefined),
    options: z.array(z.string().max(500)).max(200).optional().catch(undefined),
    // Preferences > Open questions names its line: a list too long for `options` above would not hash to it.
    hash: z
      .string()
      .regex(/^([a-f0-9]{16})?$/)
      .optional()
      .catch(undefined),
  });
  const question = typeof body?.question === 'string' ? body.question : '';
  const answer = typeof body?.answer === 'string' ? body.answer.trim() : '';
  if (!learnKey(question) || !answer)
    return NextResponse.json({ error: 'Expected { question, answer }' }, { status: 400 });
  // A Seeq cover letter, learned, went out to every later form (EDITED, 2026-12-09): a job's own answer stays there.
  if (JOB_SPECIFIC.test(question) || FOLLOW_UP.test(question) || isHiringNote({ label: question, type: 'textarea' }))
    return NextResponse.json({ learned: null, skipped: 'answer belongs to one job' });

  const supabase = createServerClient();
  // A salary you type is for that company only (owner, 2026-12-19): it never becomes an answer for every form.
  let key = learnKey(question);
  if (isExpectedPay(question)) {
    const { data: m } =
      typeof body?.matchId === 'string'
        ? await supabase
            .from('match_scores')
            .select('jobs!inner(employer, companies!inner(name))')
            .eq('user_id', userId)
            .eq('id', body.matchId)
            .maybeSingle()
        : { data: null };
    const job = (Array.isArray(m?.jobs) ? m.jobs[0] : m?.jobs) as
      { employer?: string | null; companies?: { name?: string } | { name?: string }[] } | undefined;
    const co = job?.companies;
    const company = job?.employer?.trim() || (Array.isArray(co) ? co[0]?.name : co?.name) || '';
    if (!company)
      return NextResponse.json({ learned: null, skipped: 'a salary is kept per company: no company found' });
    key = companyPayKey(company);
  }
  const { data, error } = await supabase.from('user_profiles').select('application_kit').eq('id', userId).maybeSingle();
  if (error) return serverError('API /settings/learn', error);
  if (!data) return NextResponse.json({ error: 'Complete onboarding first.' }, { status: 404 });
  const kit = cleanKit(data.application_kit);
  // A standing fact (notice, pay, shifts, remote, AI processing) also goes to its kit field: every wording gets it.
  const next = cleanKit({
    ...kit,
    ...kitFacts(question, answer),
    learned: { ...kit.learned, [key]: answer },
  });
  const { error: e } = await supabase.from('user_profiles').update({ application_kit: next }).eq('id', userId);
  if (e) return serverError('API /settings/learn', e);
  // Also into the answer bank (answer_memory flag), found again by meaning on later forms. Pay never goes there.
  if (key === learnKey(question))
    await rememberAnswer(supabase, userId, {
      field: { label: question, type: body?.type || 'text', options: body?.options },
      answer,
      jobId: null,
    }).catch(() => false);
  // Answered now, so it is no open question any more (Preferences > Open questions, migration 051).
  await forgetOpenQuestion(supabase, userId, learnKey(question), body?.hash ?? optionsHash(body?.options)).catch(
    (err: Error) => console.error('[OPEN QUESTIONS] not removed:', err.message),
  );
  return NextResponse.json({ learned: Object.keys(next.learned || {}).length });
}
