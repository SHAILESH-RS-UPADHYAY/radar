// Settings > AI keys. GET lists your keys in your order, POST checks a key with one small call and saves it sealed,
// PATCH changes a key's model or switch, the whole order, or which key a task is pinned to, DELETE removes one for
// good. A key is never sent back and never logged.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { readBody, serverError } from '@/lib/api';
import { checkKey } from '@/lib/ai/check';
import { keysReady, last4, OLD_PROVIDERS, savedKeys, sealKey } from '@/lib/ai/keys';
import { keyName, PROVIDER_IDS, PROVIDERS, type ProviderId, type SavedKey } from '@/lib/ai/providers';
import { TailorError } from '@/lib/ai/tailor';
import { readEnv } from '@/lib/env';
import { rateLimited } from '@/lib/guard';
import { publicUrl } from '@/lib/net/public';
import { flagFor } from '@/lib/user-flags';
import { isUuid } from '@/lib/validate';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const MAX_KEYS = 20;
// Printable characters only: a key goes into a request header.
const key = (min: number) =>
  z
    .string()
    .trim()
    .min(min, 'That is too short for a key. Copy the whole key.')
    .max(500, 'That is too long for a key.')
    .regex(/^[\x21-\x7e]+$/, 'There is a space or a stray character in that key. Copy it again.');
const Model = z
  .string()
  .trim()
  .max(120, 'That model name is too long.')
  .regex(/^[\w.:/@~+-]+$/, 'Type the model name as the provider writes it, without spaces.');
const Post = z.discriminatedUnion('provider', [
  z.object({ provider: z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]]), key: key(20) }),
  z.object({
    provider: z.literal('custom'),
    key: key(8),
    label: z
      .string()
      .trim()
      .min(1, 'Give the server a name.')
      .max(40, 'Keep the name under 40 characters.')
      .regex(/^\P{Cc}+$/u, 'Keep the name on one line.'), // it is printed in the log
    baseUrl: z.string().max(200, 'That address is too long.'),
    model: Model,
  }),
]);
const Patch = z.union([
  z.object({ order: z.array(z.uuid()).min(1).max(MAX_KEYS) }).strict(),
  z.object({ pin: z.enum(['tailor', 'quick']), id: z.uuid().nullable() }).strict(),
  z.object({ id: z.uuid(), model: Model.nullish(), enabled: z.boolean().optional() }).strict(),
]);

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const dbFail = (error: { code?: string; message: string }) =>
  isSchemaMissing(error)
    ? fail('Not possible yet: the database still needs an update.', 409)
    : serverError('API /ai-keys', error);

/** What the browser gets of a saved key: no column that holds it, sealed or not. */
const shown = ({ id, provider, label, base_url, model, enabled, pin_tailor, pin_quick, ...k }: SavedKey): SavedKey => ({
  id,
  provider,
  label,
  base_url,
  model,
  enabled,
  pin_tailor,
  pin_quick,
  last4: k.last4,
  last_used_at: k.last_used_at,
  last_error: k.last_error,
  last_error_at: k.last_error_at,
});

async function ready() {
  const { userId } = await auth();
  if (!userId) return { res: fail('Unauthorized', 401) };
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'byo_keys')) || !keysReady())
    return { res: NextResponse.json({ available: false }) };
  return { userId, supabase };
}

export async function GET() {
  const { res, userId, supabase } = await ready();
  if (res) return res;
  const { rows, old, error } = await savedKeys(supabase, userId);
  if (error)
    return isSchemaMissing(error) ? NextResponse.json({ available: false }) : serverError('API /ai-keys', error);
  return NextResponse.json({
    available: true,
    /** false until migration 048: Gemini and Anthropic only, in that order. */
    full: !old,
    keys: rows.map(shown),
    /** Whether RADAR's own free AI answers when none of these does. */
    shared: !!readEnv('GEMINI_API_KEY'),
  });
}

export async function POST(req: NextRequest) {
  const { res, userId, supabase } = await ready();
  if (res) return res;
  if (rateLimited(userId + ':ai-key', 5)) return fail('Too many tries. Wait a minute.', 429);
  const { data, error: wrong } = Post.safeParse(await req.json().catch(() => null));
  if (wrong) return fail(wrong.issues[0].message, 400);
  const { rows, old, error: readError } = await savedKeys(supabase, userId);
  if (readError) return serverError('API /ai-keys', readError);
  if (old && !OLD_PROVIDERS.includes(data.provider as never))
    return fail('RADAR takes Gemini and Anthropic keys only for now.', 400);

  const custom = data.provider === 'custom' ? data : null;
  const at = custom && publicUrl(custom.baseUrl.trim().replace(/\/chat\/completions\/?$/, ''));
  if (at?.error) return fail(at.error, 400);
  const row = {
    provider: data.provider,
    label: custom?.label ?? null,
    base_url: at?.url ?? null,
    model: custom?.model ?? null,
  };
  const tail = last4(data.key);
  if (!old) {
    if (rows.length >= MAX_KEYS) return fail(`You have ${MAX_KEYS} keys. Delete one first.`, 400);
    if (
      rows.some((r) => r.last4 === tail && (['provider', 'base_url', 'model'] as const).every((k) => r[k] === row[k]))
    )
      return fail('This key is already in your list.', 409);
  }
  try {
    await checkKey({
      provider: data.provider,
      name: keyName(row),
      key: data.key,
      model: row.model,
      base: at?.url,
      own: 'new',
    });
  } catch (err) {
    if (err instanceof TailorError) return fail(err.message, 400);
    return serverError('API /ai-keys', err);
  }

  const saved = { user_id: userId, provider: data.provider, key_enc: sealKey(data.key), last4: tail };
  const { data: made, error } = old
    ? await supabase.from('user_ai_keys').upsert(saved).select('provider').single()
    : await supabase
        .from('user_ai_keys')
        .insert({ ...saved, ...row, priority: Math.max(-1, ...rows.map((r) => r.priority)) + 1 })
        .select('id')
        .single();
  if (error) return serverError('API /ai-keys', { message: error.message });
  await audit(supabase, userId, 'ai_key.save', userId, { provider: data.provider });
  return NextResponse.json({ ok: true, id: (made as { id?: string }).id ?? data.provider, last4: tail });
}

export async function PATCH(req: NextRequest) {
  const { res, userId, supabase } = await ready();
  if (res) return res;
  const { data, bad } = await readBody(req, Patch);
  if (bad) return bad;
  const mine = (change: object) => supabase.from('user_ai_keys').update(change).eq('user_id', userId);

  if ('order' in data) {
    const done = await Promise.all(data.order.map((id, priority) => mine({ priority }).eq('id', id)));
    const error = done.find((d) => d.error)?.error;
    return error ? dbFail(error) : NextResponse.json({ ok: true });
  }
  if ('pin' in data) {
    const column = data.pin === 'tailor' ? 'pin_tailor' : 'pin_quick';
    // One pinned key per task: the old pin goes before the new one is set.
    let { error } = await mine({ [column]: false }).eq(column, true);
    if (!error && data.id) ({ error } = await mine({ [column]: true }).eq('id', data.id));
    return error ? dbFail(error) : NextResponse.json({ ok: true });
  }
  const { id, ...change } = data;
  // Another model starts with a clean slate: what the last one answered says nothing about it.
  const fresh = change.model === undefined ? {} : { last_error: null, last_error_at: null };
  const { data: row, error } = await mine({ ...change, ...fresh })
    .eq('id', id)
    .select('id')
    .maybeSingle();
  // A custom server has no default model, so its model cannot be cleared (23514: the table's own rule).
  if (error?.code === '23514') return fail('A server of your own needs a model name.', 400);
  if (error) return dbFail(error);
  return row ? NextResponse.json({ ok: true }) : fail('Not found', 404);
}

export async function DELETE(req: NextRequest) {
  const { res, userId, supabase } = await ready();
  if (res) return res;
  const id = req.nextUrl.searchParams.get('id') || '';
  const old = id in PROVIDERS;
  if (!old && !isUuid(id)) return fail('Expected ?id=', 400);
  const { data, error } = await supabase
    .from('user_ai_keys')
    .delete()
    .eq('user_id', userId)
    .eq(old ? 'provider' : 'id', id)
    .select('provider');
  if (error) return serverError('API /ai-keys', error);
  if (!data?.length) return fail('Not found', 404);
  await audit(supabase, userId, 'ai_key.delete', userId, { provider: data[0].provider });
  return NextResponse.json({ ok: true });
}
