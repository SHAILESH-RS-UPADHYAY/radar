// The outreach log. GET lists and counts it, POST logs one act (or answers the row that already holds it). For you in
// the browser and for your tools with an agent key: see src/lib/outreach/agent-key.ts.
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { readBody } from '@/lib/api';
import { fail, forOutreachUser } from '@/lib/outreach/agent-key';
import { KINDS, NewEntry, STATUSES } from '@/lib/outreach/entry';
import { DEFAULT_TZ, isTimeZone, listEntries, logEntry, outreachStats } from '@/lib/outreach/store';
import { isSchemaMissing } from '@/lib/supabase/errors';

export const dynamic = 'force-dynamic';

const several = <T extends readonly [string, ...string[]]>(of: T) =>
  z
    .string()
    .transform((s) => s.split(',').map((x) => x.trim()))
    .pipe(z.array(z.enum(of)))
    .optional();
const on = z.enum(['0', '1']).transform((v) => v === '1');
const Query = z.object({
  kind: several(KINDS),
  status: several(STATUSES),
  company: z.string().max(200).optional(),
  q: z.string().max(200).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  due: on.optional(),
  sort: z.enum(['newest', 'oldest', 'company', 'followup']).default('newest'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .default(50)
    .transform((n) => Math.min(n, 200)),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  stats: on.optional(),
  tz: z.string().refine(isTimeZone, 'Give a time zone such as Asia/Kolkata.').default(DEFAULT_TZ),
});

export async function GET(req: NextRequest) {
  return forOutreachUser(req, async ({ userId }, supabase) => {
    // An empty parameter is one left out.
    const params = [...req.nextUrl.searchParams].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v);
    const { data: f, error } = Query.safeParse(Object.fromEntries(params));
    if (error) return fail(`${String(error.issues[0].path[0])}: ${error.issues[0].message}`, 400);
    try {
      const [list, stats] = await Promise.all([
        listEntries(supabase, userId, f),
        f.stats ? outreachStats(supabase, userId, f.tz) : undefined,
      ]);
      return NextResponse.json({ ready: true, ...list, stats });
    } catch (err) {
      if (isSchemaMissing(err as { code?: string })) return NextResponse.json({ ready: false, entries: [], total: 0 });
      throw err;
    }
  });
}

export async function POST(req: NextRequest) {
  return forOutreachUser(req, async ({ userId, keyName }, supabase) => {
    const { data, bad } = await readBody(req, NewEntry);
    if (bad) return bad;
    const r = await logEntry(supabase, userId, data, keyName ?? 'me');
    return NextResponse.json(r, { status: r.created ? 201 : 200 });
  });
}
