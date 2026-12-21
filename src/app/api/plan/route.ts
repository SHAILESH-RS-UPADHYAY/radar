// POST /api/plan: ask for the Overclock plan. There is no payment: the admin sees the request on /admin/users.
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagOn } from '@/lib/flags';
import { serverError } from '@/lib/api';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!flagOn('plans')) return NextResponse.json({ error: 'Not available' }, { status: 404 });
  const { error } = await createServerClient()
    .from('user_profiles')
    .update({ plan_requested_at: new Date().toISOString() })
    .eq('id', userId);
  if (error)
    return isSchemaMissing(error)
      ? NextResponse.json({ error: 'Not available yet' }, { status: 503 })
      : serverError('API /plan', error);
  await audit(createServerClient(), userId, 'plan.request', userId);
  return NextResponse.json({ ok: true });
}
