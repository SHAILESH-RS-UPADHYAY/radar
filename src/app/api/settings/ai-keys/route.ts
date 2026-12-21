// Settings > AI keys. GET lists your keys (provider and last 4 characters), PUT checks a key with one free call and
// saves it sealed, DELETE removes one. A key is never sent back and never logged.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { readBody, serverError } from '@/lib/api';
import { checkKey, KEY_PROVIDERS, keysReady, last4, sealKey } from '@/lib/ai/keys';
import { rateLimited } from '@/lib/guard';
import { flagFor } from '@/lib/user-flags';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const Put = z.object({ provider: z.enum(KEY_PROVIDERS), key: z.string().trim().min(20).max(300) });

async function ready() {
  const { userId } = await auth();
  if (!userId) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!(await flagFor(createServerClient(), userId, 'byo_keys')) || !keysReady())
    return { res: NextResponse.json({ available: false }) };
  return { userId };
}

export async function GET() {
  const { res, userId } = await ready();
  if (res) return res;
  const { data, error } = await createServerClient()
    .from('user_ai_keys')
    .select('provider, last4, created_at')
    .eq('user_id', userId);
  if (error)
    return isSchemaMissing(error) ? NextResponse.json({ available: false }) : serverError('API /ai-keys', error);
  return NextResponse.json({ available: true, keys: data || [] });
}

export async function PUT(req: NextRequest) {
  const { res, userId } = await ready();
  if (res) return res;
  if (rateLimited(userId + ':ai-key', 5))
    return NextResponse.json({ error: 'Too many tries. Wait a minute.' }, { status: 429 });
  const { data, bad } = await readBody(req, Put);
  if (bad) return NextResponse.json({ error: 'Expected { provider: gemini | anthropic, key }' }, { status: 400 });
  const works = await checkKey(data.provider, data.key).catch(() => false);
  if (!works)
    return NextResponse.json(
      {
        error: `That ${data.provider === 'gemini' ? 'Gemini' : 'Anthropic'} key did not work. Check it and try again.`,
      },
      { status: 400 },
    );
  const { error } = await createServerClient()
    .from('user_ai_keys')
    .upsert({ user_id: userId, provider: data.provider, key_enc: sealKey(data.key), last4: last4(data.key) });
  if (error) return serverError('API /ai-keys', { message: error.message });
  await audit(createServerClient(), userId, 'ai_key.save', userId, { provider: data.provider });
  return NextResponse.json({ ok: true, provider: data.provider, last4: last4(data.key) });
}

export async function DELETE(req: NextRequest) {
  const { res, userId } = await ready();
  if (res) return res;
  const provider = req.nextUrl.searchParams.get('provider');
  if (!KEY_PROVIDERS.includes(provider as never))
    return NextResponse.json({ error: 'Unknown provider' }, { status: 400 });
  const { error } = await createServerClient()
    .from('user_ai_keys')
    .delete()
    .eq('user_id', userId)
    .eq('provider', provider!);
  if (error) return serverError('API /ai-keys', error);
  await audit(createServerClient(), userId, 'ai_key.delete', userId, { provider });
  return NextResponse.json({ ok: true });
}
