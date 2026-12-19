import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/client';
import { runScrape } from '@/lib/pipeline/scrape';
import { matchAllUsers } from '@/lib/pipeline/match';
import { hideCountryLimited, restoreCountryLimited } from '@/lib/pipeline/country';
import { retireClosedMatches, reviveReopenedMatches } from '@/lib/pipeline/verify';
import { isCronAuthorized } from '@/lib/pipeline/cron-auth';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// The automatic loop, every 3 hours (vercel.json): scrape every source → score new jobs for every user → strong
// matches into the Vault. .github/workflows/radar-cron.yml can call it too (manual runs, or extra runs).
const TRIGGERS = new Set(['github-actions', 'manual']);
async function handle(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const supabase = createServerClient();
  const startedAt = Date.now();
  const deadline = startedAt + 285_000;
  const asked = req.nextUrl.searchParams.get('trigger') || 'manual';
  const trigger = req.headers.get('user-agent')?.includes('vercel-cron')
    ? 'vercel-cron'
    : TRIGGERS.has(asked)
      ? asked
      : 'manual';

  const { data: run } = await supabase.from('pipeline_runs').insert({ trigger }).select('id').single();

  try {
    // Scraping stops starting companies at ~155s; with the 60s per-company limit it ends by ~215s, which
    // always leaves matching (and the Vault) its share of the 300s function.
    const scrape = await runScrape(supabase, { budgetMs: 180_000 });
    // Postings the scrape found taken down leave every Discovery list and Vault before matching; reopened ones return.
    const retired = await retireClosedMatches(supabase);
    const revived = await reviveReopenedMatches(supabase);
    const matches = await matchAllUsers(supabase, deadline);
    // New "Remote" jobs whose JD or form asks for another country's work permit leave the lists. A day's window covers
    // a run that was skipped. A failure here never fails the scan.
    let countryLimited = 0;
    for (const m of matches) {
      if (Date.now() > deadline - 30_000) break;
      await restoreCountryLimited(supabase, m.userId).catch((e) =>
        console.error('[COUNTRY] restore', m.userId, e instanceof Error ? e.message : e),
      );
      countryLimited += await hideCountryLimited(supabase, m.userId, {
        since: new Date(startedAt - 86_400_000).toISOString(),
      })
        .then((hidden) => hidden.length)
        .catch((e) => (console.error('[COUNTRY]', m.userId, e instanceof Error ? e.message : e), 0));
    }
    const vaulted = matches.reduce((s, m) => s + m.vaulted, 0);

    const summary = {
      companies_scraped: scrape.scraped,
      companies_failed: scrape.failed,
      jobs_found: scrape.totalJobs,
      jobs_embedded: scrape.embedded,
      users_matched: matches.length,
      vaulted,
      notes: {
        retired,
        revived,
        countryLimited,
        pruned: scrape.pruned,
        skippedForTime: scrape.skippedForTime,
        failures: scrape.results
          .filter((r) => r.status === 'failed')
          .map((r) => ({ company: r.company, error: r.error })),
      },
    };
    if (run)
      await supabase
        .from('pipeline_runs')
        .update({ ...summary, finished_at: new Date().toISOString() })
        .eq('id', run.id);

    return NextResponse.json({ ok: true, durationMs: Date.now() - startedAt, ...summary, matches });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (run)
      await supabase
        .from('pipeline_runs')
        .update({ finished_at: new Date().toISOString(), notes: { error: message } })
        .eq('id', run.id);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
