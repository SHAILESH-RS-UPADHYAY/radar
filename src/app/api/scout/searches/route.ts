// Recon's saved searches (internal name: scout; flag scout, migrations 042 and 045). GET lists yours, POST adds one (up
// to your plan's saved_search count), PATCH { id, ... } changes what it sends, DELETE ?id= removes one. Before 045 the
// new filters are not saved: every search keeps their defaults (2 years at most), and `filters` tells the page so.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { LIMITS, planOf } from '@/lib/plans';
import { flagOn } from '@/lib/flags';
import { serverError } from '@/lib/api';
import { isUuid } from '@/lib/validate';
import { DEFAULTS, PAY_CURRENCIES, withDefaults, type Remote, type SavedSearch } from '@/lib/scout/search';

export const dynamic = 'force-dynamic';

async function gate() {
  const { userId } = await auth();
  if (!userId) return { stop: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'scout')))
    return { stop: NextResponse.json({ available: false }, { status: 404 }) };
  return { userId, supabase };
}

// Each message is read by the person filling the form, beside the box `field` names.
const NAME = 'Give the search a name of 1 to 80 characters.';
const SCORE = 'Lowest match score: a whole number from 0 to 100.';
const YEARS = 'Max experience: a whole number from 0 to 20.';
const PAY = 'Lowest pay: write the full yearly figure in digits, such as 1000000 for 10 lakh.';
const words = (what: string) =>
  z
    .array(z.string().trim().min(1).max(60, `${what}: at most 60 characters each. Put commas between them.`))
    .max(20, `${what}: at most 20.`);
const Search = z.object({
  name: z.string({ error: NAME }).trim().min(1, NAME).max(80, NAME),
  terms: words('Job titles').optional(),
  places: words('Places').optional(),
  minScore: z.number({ error: SCORE }).int(SCORE).min(0, SCORE).max(100, SCORE).optional(),
  maxYears: z.number({ error: YEARS }).int(YEARS).min(0, YEARS).max(20, YEARS).nullable().optional(),
  remote: z
    .enum(['any', 'remote', 'anywhere'] satisfies Remote[], { error: 'Pick one of the remote options.' })
    .optional(),
  visa: z.boolean().optional(),
  payFloor: z.number({ error: PAY }).int(PAY).min(1000, PAY).max(1_000_000_000, PAY).nullable().optional(),
  payCurrency: z.enum(PAY_CURRENCIES, { error: 'Pick a currency from the list.' }).optional(),
  aiOnly: z.boolean().optional(),
});
const Change = Search.partial().extend({ id: z.uuid({ error: 'Expected the search’s id.' }) });

async function read<S extends z.ZodType>(req: NextRequest, schema: S) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (parsed.success) return { body: parsed.data as z.infer<S> };
  const { message, path } = parsed.error.issues[0];
  const field = path[0];
  return {
    bad: NextResponse.json({ error: field ? message : 'Expected a search: { name, ... }', field }, { status: 400 }),
  };
}

type Row = Record<string, unknown>;
const given = (row: Row) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined));
/** The columns a body sets: those of migration 042, and those 045 adds. */
function columns(b: Partial<z.infer<typeof Search>>) {
  return {
    old: given({ name: b.name, terms: b.terms, places: b.places, min_score: b.minScore }),
    added: given({
      max_years: b.maxYears,
      remote: b.remote,
      visa: b.visa,
      ...(b.payFloor === undefined
        ? {}
        : { pay_floor: b.payFloor, pay_currency: b.payFloor === null ? null : (b.payCurrency ?? 'INR') }),
      ai_only: b.aiOnly,
    }),
  };
}
/** Writes both sets of columns; a database without 045 gets the old ones alone. */
async function save<R extends { error: { code?: string; message?: string } | null }>(
  { old, added }: { old: Row; added: Row },
  write: (row: Row) => PromiseLike<R>,
): Promise<R> {
  const all = await write({ ...old, ...added });
  return isSchemaMissing(all.error) ? write(old) : all;
}

export async function GET() {
  const g = await gate();
  if (g.stop) return g.stop;
  const [{ data, error }, probe] = await Promise.all([
    g.supabase!.from('saved_searches').select('*').eq('user_id', g.userId!).order('created_at'),
    g.supabase!.from('saved_searches').select('max_years').eq('user_id', g.userId!).limit(1),
  ]);
  if (error)
    return isSchemaMissing(error) ? NextResponse.json({ available: false }) : serverError('API /scout/searches', error);
  return NextResponse.json({
    available: true,
    filters: !isSchemaMissing(probe.error),
    searches: ((data || []) as SavedSearch[]).map(withDefaults),
  });
}

export async function POST(req: NextRequest) {
  const g = await gate();
  if (g.stop) return g.stop;
  const { body, bad } = await read(req, Search);
  if (bad) return bad;
  // Your plan sets how many searches you keep (flag plans); with plans off there is no count.
  const max = flagOn('plans') ? LIMITS[await planOf(g.supabase!, g.userId!)].saved_search : null;
  if (max !== null) {
    const { count } = await g
      .supabase!.from('saved_searches')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', g.userId!);
    if ((count || 0) >= max)
      return NextResponse.json(
        { error: `Your plan keeps ${max} Recon searches. Remove one or ask for Overclock.` },
        { status: 403 },
      );
  }
  const { old, added } = columns(body);
  const row = {
    old: { user_id: g.userId, terms: [], places: [], min_score: 60, ...old },
    added: { ...DEFAULTS, ...added },
  };
  const { data, error } = await save(row, (r) => g.supabase!.from('saved_searches').insert(r).select().single());
  if (error) return serverError('API /scout/searches', error);
  return NextResponse.json({ search: withDefaults(data) });
}

export async function PATCH(req: NextRequest) {
  const g = await gate();
  if (g.stop) return g.stop;
  const { body, bad } = await read(req, Change);
  if (bad) return bad;
  const { old, added } = columns(body);
  // Read afresh: the next run looks through the last 7 days again with the new filters.
  const { data, error } = await save({ old: { ...old, last_run_at: null }, added }, (r) =>
    g.supabase!.from('saved_searches').update(r).eq('id', body.id).eq('user_id', g.userId!).select().maybeSingle(),
  );
  if (error) return serverError('API /scout/searches', error);
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ search: withDefaults(data) });
}

export async function DELETE(req: NextRequest) {
  const g = await gate();
  if (g.stop) return g.stop;
  const id = req.nextUrl.searchParams.get('id');
  if (!isUuid(id)) return NextResponse.json({ error: 'Expected ?id=' }, { status: 400 });
  const { error } = await g.supabase!.from('saved_searches').delete().eq('id', id!).eq('user_id', g.userId!);
  if (error) return serverError('API /scout/searches', error);
  return NextResponse.json({ ok: true });
}
