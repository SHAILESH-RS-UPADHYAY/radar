// Who is calling /api/outreach: you in the browser (Clerk), or a tool of yours with a personal agent key. Only the
// SHA-256 of a key is stored, a key opens the outreach routes and nothing else, and it is never logged.
import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serverError } from '@/lib/api';
import { rateLimited } from '@/lib/guard';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';

export const newAgentKey = () => 'radar_ak_' + randomBytes(32).toString('base64url');
export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** The agent key a request carries, well formed or not, else null. */
export const agentKeyIn = (req: Request): string | null =>
  /^bearer\s+(radar_ak_.*)$/i.exec(req.headers.get('authorization')?.trim() ?? '')?.[1] ?? null;

export const fail = (error: string, status: number, more: object = {}) =>
  NextResponse.json({ error, ...more }, { status });
export const NOT_READY = 'Not possible yet: the database still needs an update.';
const SLOW_DOWN = 'Too many requests. Wait a minute and try again.';

export type OutreachUser = { userId: string; via: 'session' | 'key'; keyName?: string };

/** With an agent key on the request only the key decides, whatever cookie came along. Throws a database error. */
export async function outreachUser(
  req: Request,
  supabase: SupabaseClient,
): Promise<{ who: OutreachUser; res?: undefined } | { who?: undefined; res: NextResponse }> {
  const key = agentKeyIn(req);
  if (key === null) {
    const { userId } = await auth();
    if (!userId) return { res: fail('Unauthorized', 401) };
    if (rateLimited(userId + ':outreach', 120)) return { res: fail(SLOW_DOWN, 429) };
    return { who: { userId, via: 'session' } };
  }
  const { data: row, error } = /^radar_ak_[\w-]{43}$/.test(key)
    ? await supabase
        .from('agent_keys')
        .select('id, user_id, name, last_used_at')
        .eq('key_hash', hashKey(key))
        .is('revoked_at', null)
        .maybeSingle()
    : { data: null, error: null };
  if (error) throw error;
  if (!row) {
    // The last address in the list is the one our own proxy saw; the ones before it are the caller's word.
    const ip = req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'unknown';
    if (rateLimited('agent-key-wrong:' + ip, 10)) return { res: fail(SLOW_DOWN, 429) };
    return { res: fail('This agent key is wrong or was revoked. Make a new one in Settings.', 401) };
  }
  if (rateLimited('agent-key:' + row.id, 60)) return { res: fail(SLOW_DOWN, 429) };
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000)
    await supabase
      .from('agent_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('user_id', row.user_id);
  return { who: { userId: row.user_id, via: 'key', keyName: row.name } };
}

/** Run an outreach route for its caller: 401 and 429 before it, 409 while the tables are missing, 500 without details. */
export async function forOutreachUser(
  req: Request,
  run: (who: OutreachUser, supabase: SupabaseClient) => Promise<Response>,
): Promise<Response> {
  try {
    const supabase = createServerClient();
    const { who, res } = await outreachUser(req, supabase);
    return res ?? (await run(who, supabase));
  } catch (err) {
    return isSchemaMissing(err as { code?: string }) ? fail(NOT_READY, 409) : serverError('API /outreach', err);
  }
}
