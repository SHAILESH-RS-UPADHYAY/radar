import { after, NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { matchUser, MatchError } from '@/lib/pipeline/match';
import { retireClosedMatches, reviveReopenedMatches } from '@/lib/pipeline/verify';
import { explainVectorError } from '@/lib/ai/embeddings';
import type { ScanEvent } from '@/lib/autopilot/scan-events';
import { readAlertsIfStale, runScrape } from '@/lib/pipeline/scrape';
import { ensureCompaniesSeeded } from '@/lib/scraper/seed';
import { syncGmailIfStale } from '@/lib/integrations/gmail';

// A scan reads ~27k open jobs and saves ~16k scores (Dec 2026): past 60 s, so it was cut off and failed.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// A scan scores hundreds of jobs; a double click or a stuck button should not run it twice.
const COOLDOWN_MS = 15_000;

const failure = (err: unknown) => {
  const config = explainVectorError(err);
  const status = config ? 503 : err instanceof MatchError ? err.status : 500;
  const error = config || (err instanceof Error ? err.message : String(err));
  console.error('[MATCH]', error);
  return { error, status };
};

// POST /api/match — rescore every open job for you. With ?stream=1 the answer is one JSON event per line, sent as each
// stage finishes (the SCAN://LIVE console draws them); without it, one JSON summary at the end.
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const supabase = createServerClient();
  const { data: last } = await supabase.from('user_profiles').select('last_matched_at').eq('id', userId).maybeSingle();
  const since = last?.last_matched_at ? Date.now() - Date.parse(last.last_matched_at) : Infinity;
  if (since < COOLDOWN_MS) {
    const wait = Math.ceil((COOLDOWN_MS - since) / 1000);
    return NextResponse.json(
      { error: 'Scanned a moment ago. Try again in ' + wait + 's.' },
      { status: 429, headers: { 'retry-after': String(wait) } },
    );
  }

  // Sources added since the last pipeline run (new seed companies) have never been read: read a few after the answer
  // is sent, so the next scan already scores their jobs instead of waiting for the 6-hourly cron.
  after(async () => {
    await ensureCompaniesSeeded(supabase).catch(() => {});
    const { data: fresh } = await supabase
      .from('companies')
      .select('id')
      .eq('is_active', true)
      .is('last_scraped_at', null)
      .not('ats_provider', 'is', null)
      .neq('ats_provider', 'custom')
      .limit(12);
    if (!fresh?.length) return;
    const done = await runScrape(supabase, { budgetMs: 50_000, companyIds: fresh.map((c) => c.id) }).catch((e) => {
      console.warn('[MATCH] new-source scrape failed:', e instanceof Error ? e.message : e);
      return null;
    });
    if (done) console.log('[MATCH] read', done.scraped, 'new sources,', done.totalJobs, 'jobs');
  });

  // Closed postings leave your lists first, and reopened ones come back, so the scan shows only live jobs.
  const run = async (report: (e: ScanEvent) => void) => {
    // Alert emails read in the last hour are skipped; older ones are read first so their jobs are scored now. Your own
    // inbox likewise, so roles you applied to on other sites are known before the scan holds back repeats.
    const [alerts, inbox] = await Promise.all([
      readAlertsIfStale(supabase).catch((e) => {
        console.warn('[MATCH] alert emails not read:', e instanceof Error ? e.message : e);
        return null;
      }),
      syncGmailIfStale(supabase, userId).catch((e) => ({
        linked: true,
        minutes: null,
        mails: 0,
        found: 0,
        error: 'Gmail not read: ' + (e instanceof Error ? e.message : String(e)),
      })),
    ]);
    if (alerts) console.log('[MATCH] alert emails brought', alerts.totalJobs, 'jobs,', alerts.embedded, 'new');
    report({ stage: 'inbox', ...inbox });
    const retired = await retireClosedMatches(supabase, userId);
    await reviveReopenedMatches(supabase, userId);
    report({ stage: 'retire', closed: retired });
    return { summary: await matchUser(supabase, userId, report), retired };
  };

  if (req.nextUrl.searchParams.get('stream') === '1') {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        // Closing the console cancels the stream; the scan still finishes and saves, it just stops reporting.
        let open = true;
        const send = (e: ScanEvent) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
          } catch {
            open = false;
          }
        };
        try {
          const { summary, retired } = await run(send);
          send({ stage: 'done', total: summary.total, vaulted: summary.vaulted, retired, message: summary.message });
        } catch (err) {
          send({ stage: 'error', ...failure(err) });
        } finally {
          try {
            controller.close();
          } catch {
            // Already cancelled by the reader.
          }
        }
      },
    });
    return new Response(stream, {
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  try {
    const { summary, retired } = await run(() => {});
    return NextResponse.json({
      message:
        (summary.message || 'Computed ' + summary.total + ' matches, ' + summary.vaulted + ' new in your Vault') +
        (retired ? ` · ${retired} closed postings cleared` : ''),
      ...summary,
      retired,
    });
  } catch (err) {
    const { error, status } = failure(err);
    return NextResponse.json({ error }, { status });
  }
}
