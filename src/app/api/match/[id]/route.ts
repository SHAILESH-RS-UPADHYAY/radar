// GET /api/match/:id — one of your matches in detail, for the job selected in Recon's inbox: the skills you have and
// miss, when it was posted, and what the posting says the job is.
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { serverError } from '@/lib/api';
import { isUuid } from '@/lib/validate';
import { jobDetail } from '@/lib/scout/view';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data, error } = await jobDetail(createServerClient(), userId, id);
  if (error) return serverError('API /match/:id', error);
  return data ? NextResponse.json(data) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}
