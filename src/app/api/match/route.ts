import { after, NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { matchUser, MatchError } from '@/lib/pipeline/match';
import { retireClosedMatches, reviveReopenedMatches } from '@/lib/pipeline/verify';
import { NO_KEY } from '@/lib/ai/providers';
import { canAskAi } from '@/lib/ai/route';
import { TailorError } from '@/lib/ai/tailor';
import { keyStatus } from '@/lib/api';
import type { ScanEvent } from '@/lib/autopilot/scan-events';
import { readAlertsIfStale, runScrape } from '@/lib/pipeline/scrape';
import { ensureCompaniesSeeded } from '@/lib/scraper/seed';
import { syncGmailIfStale } from '@/lib/integrations/gmail';

// A scan reads ~27k open jobs and saves ~16k scores (Dec 2026): past 60 s, so it was cut off and failed.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// A scan scores hundreds of jobs; a double click or a stuck button should not run it twice.
const COOLDOWN_MS = 15_000;

/** What the console shows of a failed scan: our own sentences only. Anything else (a provider's or a database's words)
 * goes to the log. The key's code is in the body and not in a header: SCAN://LIVE shows the panel itself. */
const failure = (err: unknown) => {
  console.error('[MATCH]', err instanceof Error ? err.message : err);
  if (err instanceof TailorError) return { error: err.message, code: err.code, status: keyStatus(err) };
  if (err instanceof MatchError) return { error: err.message, status: err.status };
  return { error: 'The scan did not finish. Try again in a minute.', status: 500 };
};

// POST /api/match — rescore every open job for you. With ?stream=1 the answer is one JSON event per line, sent as each
// stage finishes (the SCAN://LIVE console draws them); without it, one JSON summary at the end.
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const supabase = createServerClient();
  // No key, no scan (the owner's rule, batch 16), also when a vector made earlier would do. The pipeline still scores new
  // jobs for the account every 3 hours, without any AI, so Discovery has something to look at.
  if (!(await canAskAi(supabase, userId))) return NextResponse.json({ error: NO_KEY, code: 'no_key' }, { status: 409 });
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
    // Your inbox (when its last read is over an hour old) is read alongside the whole scan, which waits for it only
    // where it looks for roles you applied to: an application sent on another site is known by then.
    const inbox = syncGmailIfStale(supabase, userId)
      .catch((e) => ({
        linked: true,
        minutes: null,
        mails: 0,
        found: 0,
        error: 'Gmail not read: ' + (e instanceof Error ? e.message : String(e)),
      }))
      .then((read) => report({ stage: 'inbox', ...read }));
    // Alert emails read in the last hour are skipped; older ones are read first so their jobs are scored now.
    const alerts = await readAlertsIfStale(supabase).catch((e) => {
      console.warn('[MATCH] alert emails not read:', e instanceof Error ? e.message : e);
      return null;
    });
    if (alerts) console.log('[MATCH] alert emails brought', alerts.totalJobs, 'jobs,', alerts.embedded, 'new');
    const retired = await retireClosedMatches(supabase, userId);
    await reviveReopenedMatches(supabase, userId);
    report({ stage: 'retire', closed: retired });
    return { summary: await matchUser(supabase, userId, report, undefined, inbox), retired };
  };

  if (req.nextUrl.searchParams.get('stream') === '1') {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        // Closing the console cancels the stream; the scan still finishes and saves, it just stops reporting.
        let open = true;
        const write = (text: string) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            open = false;
          }
        };
        const send = (e: ScanEvent) => write(JSON.stringify(e) + '\n');
        // A blank line every 10 s (the console skips them): proxies cut a stream that stays silent for long, and the
        // console then lost every stage of a scan that went on to finish (a long first Gmail read, Dec 2026).
        const beat = setInterval(() => write('\n'), 10_000);
        try {
          const { summary, retired } = await run(send);
          send({ stage: 'done', total: summary.total, vaulted: summary.vaulted, retired, message: summary.message });
        } catch (err) {
          send({ stage: 'error', ...failure(err) });
        } finally {
          clearInterval(beat);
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
    const { status, ...body } = failure(err);
    return NextResponse.json(body, { status });
  }
}
