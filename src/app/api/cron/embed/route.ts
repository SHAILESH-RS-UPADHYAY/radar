import { NextRequest, NextResponse } from 'next/server';
import { isCronAuthorized } from '@/lib/pipeline/cron-auth';
import { backfillEmbeddings, poolRestsUntil } from '@/lib/ai/embeddings';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// GET /api/cron/embed — gives open jobs without a vector one, for about 3½ minutes, paced to Gemini's free 30,000
// tokens a minute (about 25 jobs a minute). Vercel Cron calls it every 20 minutes (vercel.json); with nothing to
// embed it returns at once. It is the only regular user of RADAR's own Gemini key; when Google says the quota is spent,
// the runs until poolRestsUntil do nothing.
async function handle(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const startedAt = Date.now();
  const BATCH = 20;
  let embedded = 0;
  let error: string | undefined;
  try {
    while (Date.now() - startedAt < 200_000) {
      const n = await backfillEmbeddings(BATCH);
      embedded += n;
      if (n < BATCH) break;
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const rests = poolRestsUntil();
  const waitsUntil = rests ? new Date(rests).toISOString() : undefined;
  const left = Date.now() - startedAt < 200_000 ? 0 : 'more';
  // One line per run in the Vercel logs: how many vectors were made and why it stopped.
  (error ? console.error : console.log)('[EMBED-CRON]', JSON.stringify({ embedded, error, left, waitsUntil }));
  return NextResponse.json(
    { ok: !error, embedded, left, waitsUntil, error, durationMs: Date.now() - startedAt },
    { status: error ? 500 : 200 },
  );
}

export const GET = handle;
export const POST = handle;
