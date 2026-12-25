// /api/admin/users (admin only; anyone else gets a 404). GET: every account with its plan, a pending Overclock
// request, its own feature switches, the providers it has saved an AI key for (never the key) and today's use. PATCH { userId, plan?, flags? }: change them.
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { isAdmin } from '@/lib/admin';
import { readBody, serverError } from '@/lib/api';
import { FLAGS } from '@/lib/flags';
import { PLANS } from '@/lib/plans';
import { usageDay } from '@/lib/usage';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

async function gate() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isAdmin())) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return null;
}

export async function GET() {
  const closed = await gate();
  if (closed) return closed;
  const supabase = createServerClient();
  const [{ data: users, error }, { data: usage }, { data: saved, error: keysError }] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('id, email, full_name, plan, plan_requested_at, flags, created_at')
      .order('created_at', { ascending: true })
      .limit(1000),
    supabase.from('usage_daily').select('user_id, action, count').eq('day', usageDay()).neq('user_id', '*'),
    supabase.from('user_ai_keys').select('user_id, provider').order('user_id'),
  ]);
  if (error)
    return isSchemaMissing(error) ? NextResponse.json({ ready: false }) : serverError('API /admin/users', error);
  const today = new Map<string, Record<string, number>>();
  for (const u of usage || []) today.set(u.user_id, { ...today.get(u.user_id), [u.action]: u.count });
  const keys = new Map<string, string[]>();
  for (const k of saved || []) keys.set(k.user_id, [...new Set([...(keys.get(k.user_id) || []), k.provider])]);
  return NextResponse.json({
    ready: true,
    flags: FLAGS,
    users: (users || []).map((u) => ({
      ...u,
      today: today.get(u.id) || {},
      /** null: could not be read. */
      keys: keysError ? null : keys.get(u.id) || [],
    })),
  });
}

const Patch = z.object({
  userId: z.string().min(1).max(100),
  plan: z.enum(PLANS).optional(),
  flags: z.array(z.enum(FLAGS)).max(FLAGS.length).optional(),
});

export async function PATCH(req: Request) {
  const closed = await gate();
  if (closed) return closed;
  const { data, bad } = await readBody(req, Patch);
  if (bad) return bad;
  const update: Record<string, unknown> = {};
  if (data.plan) Object.assign(update, { plan: data.plan, plan_requested_at: null });
  if (data.flags) update.flags = [...new Set(data.flags)];
  if (!Object.keys(update).length) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  const { error } = await createServerClient().from('user_profiles').update(update).eq('id', data.userId);
  if (error) return serverError('API /admin/users', error);
  const { userId: actor } = await auth();
  await audit(createServerClient(), actor || 'admin', 'admin.user_update', data.userId, update);
  return NextResponse.json({ ok: true });
}
