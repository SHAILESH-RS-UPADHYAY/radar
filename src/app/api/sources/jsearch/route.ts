import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { readBody, serverError } from '@/lib/api';
import { JSEARCH, jsearchCaps, jsearchSettings, queriesFor, readSettings } from '@/lib/scraper/jsearch';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { usedToday } from '@/lib/usage';
import { flagFor } from '@/lib/user-flags';

export const dynamic = 'force-dynamic';

const hidden = () => NextResponse.json({ available: false });
const keySet = () => !!(process.env.JSEARCH_API_KEY?.trim() || process.env.RAPIDAPI_KEY?.trim());

// GET — your JSearch settings and today's use. { available: false } while the feature is off or not set up.
export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await flagFor(createServerClient(), userId, 'jsearch'))) return hidden();
  try {
    const supabase = createServerClient();
    const { data, error } = await supabase
      .from('user_sources')
      .select('enabled, settings')
      .eq('user_id', userId)
      .eq('source', JSEARCH)
      .maybeSingle();
    if (error) return isSchemaMissing(error) ? hidden() : serverError('sources/jsearch', error);
    const settings = readSettings(data?.settings);
    return NextResponse.json({
      available: true,
      keySet: keySet(),
      enabled: !!data?.enabled,
      settings,
      searches: queriesFor(settings).length,
      caps: jsearchCaps(),
      used: await usedToday(supabase, userId, JSEARCH),
    });
  } catch (err) {
    return serverError('sources/jsearch', err);
  }
}

const body = z.object({ enabled: z.boolean(), settings: jsearchSettings });

// PUT { enabled, settings: { terms, places, posted } } — save them. Missing parts take the defaults.
export async function PUT(req: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await flagFor(createServerClient(), userId, 'jsearch')))
    return NextResponse.json({ error: 'Not available' }, { status: 404 });
  const { data, bad } = await readBody(req, body);
  if (bad) return bad;
  const { error } = await createServerClient()
    .from('user_sources')
    .upsert({ user_id: userId, source: JSEARCH, ...data, updated_at: new Date().toISOString() });
  if (error)
    return isSchemaMissing(error)
      ? NextResponse.json({ error: 'Not available' }, { status: 404 })
      : serverError('sources/jsearch', error);
  return NextResponse.json({ ok: true, ...data, searches: queriesFor(data.settings).length });
}
