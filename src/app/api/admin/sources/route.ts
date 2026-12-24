// GET /api/admin/sources: reads, failures and jobs found per source over the last 7 days (migration 037), the
// sources that wait after failed reads, and your own new matches per source over the last two days.
// Admin only; anyone else gets a 404, so the page does not show it exists.
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { isAdmin } from '@/lib/admin';
import { loadFresh } from '@/lib/discovery/fresh';
import { sittingOut } from '@/lib/pipeline/scrape';
import { SOURCE_NAMES } from '@/lib/scraper/catalog';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isAdmin())) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const supabase = createServerClient();
  const { data, error } = await supabase.rpc('source_health');
  if (error) {
    if (isSchemaMissing(error)) return NextResponse.json({ ready: false });
    console.error('[ADMIN] source_health:', error.message);
    return NextResponse.json({ error: 'Could not read source health' }, { status: 500 });
  }
  const names = SOURCE_NAMES as Record<string, string>;
  // Neither of the two reads below may take the page down: each is left out when it fails.
  const waits = await sittingOut(supabase).catch(() => null);
  const { data: boards } = waits?.size
    ? await supabase
        .from('companies')
        .select('id, name, ats_provider')
        .in('id', [...waits.keys()])
    : { data: [] };
  const waiting = (boards || [])
    .map((c) => ({ name: c.name as string, source: names[c.ats_provider] || c.ats_provider, ...waits!.get(c.id)! }))
    .sort((a, b) => a.until.localeCompare(b.until));
  const { data: me } = await supabase.from('user_profiles').select('vault_min_score').eq('id', userId).maybeSingle();
  const fresh = await loadFresh(supabase, userId, me?.vault_min_score ?? 80).catch(() => null);
  return NextResponse.json({
    ready: true,
    waiting,
    fresh,
    sources: (data || []).map((r: { provider: string }) => ({ ...r, name: names[r.provider] || r.provider })),
  });
}
