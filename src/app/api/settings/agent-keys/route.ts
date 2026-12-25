// Settings > Agent keys: the personal keys your tools use on /api/outreach. GET lists the live ones, POST makes one
// and shows it that one time, DELETE revokes one. In the browser only: an agent key never opens this route.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { readBody, serverError } from '@/lib/api';
import { audit } from '@/lib/audit';
import { rateLimited } from '@/lib/guard';
import { agentKeyIn, fail, hashKey, newAgentKey, NOT_READY } from '@/lib/outreach/agent-key';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';

export const dynamic = 'force-dynamic';

const MAX_KEYS = 10;
const Post = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Give the key a name.')
    .max(60, 'Keep the name under 60 characters.')
    .regex(/^\P{Cc}+$/u, 'Keep the name on one line.'),
});

const dbFail = (error: { code?: string; message: string }) =>
  isSchemaMissing(error) ? fail(NOT_READY, 409) : serverError('API /agent-keys', error);

async function owner(req: Request) {
  const { userId } = agentKeyIn(req) === null ? await auth() : { userId: null };
  return userId ? { userId, supabase: createServerClient() } : { res: fail('Unauthorized', 401) };
}
const live = ({ supabase, userId }: { supabase: ReturnType<typeof createServerClient>; userId: string }) =>
  supabase
    .from('agent_keys')
    .select('id, name, last4, created_at, last_used_at')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false });

export async function GET(req: NextRequest) {
  const me = await owner(req);
  if (me.res) return me.res;
  const { data, error } = await live(me);
  if (error) return isSchemaMissing(error) ? NextResponse.json({ available: false, keys: [] }) : dbFail(error);
  return NextResponse.json({ available: true, keys: data ?? [] });
}

export async function POST(req: NextRequest) {
  const me = await owner(req);
  if (me.res) return me.res;
  const { userId, supabase } = me;
  if (rateLimited(userId + ':agent-key', 10)) return fail('Too many tries. Wait a minute.', 429);
  const { data, bad } = await readBody(req, Post);
  if (bad) return bad;
  const { data: keys, error: readError } = await live(me);
  if (readError) return dbFail(readError);
  if ((keys?.length ?? 0) >= MAX_KEYS) return fail(`You have ${MAX_KEYS} keys. Revoke one first.`, 400);
  const key = newAgentKey();
  const last4 = key.slice(-4);
  const { data: made, error } = await supabase
    .from('agent_keys')
    .insert({ user_id: userId, name: data.name, key_hash: hashKey(key), last4 })
    .select('id')
    .single();
  if (error) return dbFail(error);
  await audit(supabase, userId, 'agent_key.create', made.id, { name: data.name });
  return NextResponse.json({ id: made.id, name: data.name, last4, key }, { status: 201 });
}

/** The key's id in the body, or as ?id=. */
export async function DELETE(req: NextRequest) {
  const me = await owner(req);
  if (me.res) return me.res;
  const { userId, supabase } = me;
  const body = await req.json().catch(() => null);
  const { data: id } = z.uuid().safeParse(body?.id ?? req.nextUrl.searchParams.get('id'));
  if (!id) return fail('Expected { id }', 400);
  const { data, error } = await supabase
    .from('agent_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', id)
    .is('revoked_at', null)
    .select('id');
  if (error) return dbFail(error);
  if (!data?.length) return fail('Not found', 404);
  await audit(supabase, userId, 'agent_key.revoke', id);
  return NextResponse.json({ ok: true });
}
