// A list you kept elsewhere, merged into the outreach log. With dryRun it only says what would happen.
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { readBody } from '@/lib/api';
import { forOutreachUser } from '@/lib/outreach/agent-key';
import { NewEntry } from '@/lib/outreach/entry';
import { importEntries } from '@/lib/outreach/store';

export const dynamic = 'force-dynamic';

const Body = z.object({ entries: z.array(NewEntry).min(1).max(500), dryRun: z.boolean().optional() });

export async function POST(req: NextRequest) {
  return forOutreachUser(req, async ({ userId, keyName }, supabase) => {
    const { data, bad } = await readBody(req, Body);
    if (bad) return bad;
    return NextResponse.json(await importEntries(supabase, userId, data.entries, keyName ?? 'me', data.dryRun));
  });
}
