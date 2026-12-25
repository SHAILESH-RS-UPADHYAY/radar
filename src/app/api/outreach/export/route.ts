// The whole outreach log as a CSV file, newest first.
import type { NextRequest } from 'next/server';
import { forOutreachUser } from '@/lib/outreach/agent-key';
import { exportEntries } from '@/lib/outreach/store';
import { toCsv } from '@/lib/outreach/table';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return forOutreachUser(req, async ({ userId }, supabase) => {
    const csv = toCsv(await exportEntries(supabase, userId));
    return new Response(csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="outreach-${new Date().toISOString().slice(0, 10)}.csv"`,
        'cache-control': 'no-store',
      },
    });
  });
}
