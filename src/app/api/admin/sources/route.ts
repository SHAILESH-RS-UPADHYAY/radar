// GET /api/admin/sources: reads, failures and jobs found per source over the last 7 days (migration 037).
// Admin only; anyone else gets a 404, so the page does not show it exists.
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { isAdmin } from '@/lib/admin';
import { SOURCE_NAMES } from '@/lib/scraper/catalog';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isAdmin())) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data, error } = await createServerClient().rpc('source_health');
  if (error) {
    if (isSchemaMissing(error)) return NextResponse.json({ ready: false });
    console.error('[ADMIN] source_health:', error.message);
    return NextResponse.json({ error: 'Could not read source health' }, { status: 500 });
  }
  const names = SOURCE_NAMES as Record<string, string>;
  return NextResponse.json({
    ready: true,
    sources: (data || []).map((r: { provider: string }) => ({ ...r, name: names[r.provider] || r.provider })),
  });
}
