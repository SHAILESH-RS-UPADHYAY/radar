// GET /api/usage: your plan and what is left of today's allowance (the extension shows the fills left).
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { remaining } from '@/lib/plans';
import { flagOn } from '@/lib/flags';
import { serverError } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!flagOn('plans')) return NextResponse.json({ available: false });
  try {
    return NextResponse.json({ available: true, ...(await remaining(createServerClient(), userId)) });
  } catch (e) {
    return serverError('API /usage', e);
  }
}
