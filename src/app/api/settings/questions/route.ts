// Preferences > Open questions (migration 051). GET lists the form questions RADAR left to you, the ones asked on
// most forms first. DELETE ?key=&hash= takes one off the list. An answer is saved through /api/settings/learn, which
// takes its question off the list itself.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { serverError } from '@/lib/api';
import { forgetOpenQuestion, listOpenQuestions } from '@/lib/apply/open-questions';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const questions = await listOpenQuestions(createServerClient(), userId);
    return NextResponse.json(questions ? { available: true, questions } : { available: false });
  } catch (e) {
    return serverError('API /settings/questions', e);
  }
}

export async function DELETE(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const key = req.nextUrl.searchParams.get('key') || '';
  const hash = req.nextUrl.searchParams.get('hash') || '';
  // A learnKey (lower case words, 200 at most) and the hash of the choices (16 hex characters, or none).
  if (!/^[a-z0-9 ]{1,200}$/.test(key) || !/^([a-f0-9]{16})?$/.test(hash))
    return NextResponse.json({ error: 'Expected ?key=&hash=' }, { status: 400 });
  try {
    await forgetOpenQuestion(createServerClient(), userId, key, hash);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError('API /settings/questions', e);
  }
}
