// What happens after a Yes in Recon (migration 049). The API puts the job in the queue and answers at once; the Recon
// worker (scripts/scout.ts) takes it, tailors the resume and writes the letter, and the card goes from queued through
// running to ready, or to failed with the reason. The queue is four columns of scout_items.
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { withAccount } from '@/lib/ai/route';
import { overclockMatch } from '@/lib/autopilot/overclock';
import { log } from '@/lib/log';

export type TailorState = 'queued' | 'running' | 'ready' | 'failed';
interface Job {
  id: string;
  user_id: string;
  match_id: string;
  tailor_state: TailorState;
  tailor_at: string;
  tailor_tries: number;
}

/** How long a try may take before the job counts as dropped and is taken again. */
const LEASE_MS = 10 * 60_000;
/** The wait before the second, third and fourth try. */
const BACKOFF_MS = [20_000, 60_000, 180_000];
/** Jobs tailored side by side. ponytail: one number for everyone; a share per account if many use Recon at once. */
const AT_ONCE = 3;

const iso = (ms: number) => new Date(ms).toISOString();

/** Null when trying again cannot help (no resume, a refusal, no key), else the wait before try `tries` + 1. Pure. */
export function retryIn(error: unknown, tries: number): number | null {
  const status = (error as { status?: number })?.status ?? 500;
  if (status < 500 && status !== 429 && status !== 408) return null;
  if (status === 503) return null; // no AI key at all: a busy AI is a 429 or a 502
  return BACKOFF_MS[tries - 1] ?? null;
}

/** The next jobs whose time has come, marked as running. Two workers never get the same one. */
export async function claim(supabase: SupabaseClient, take: number, now = Date.now()) {
  const { data, error } = await supabase
    .from('scout_items')
    .select('id, user_id, match_id, tailor_state, tailor_at, tailor_tries')
    .in('tailor_state', ['queued', 'running'])
    .lte('tailor_at', iso(now))
    .order('tailor_at')
    .limit(take);
  if (error) return { jobs: [] as Job[], error };
  const jobs: Job[] = [];
  for (const job of (data || []) as Job[]) {
    const { data: mine } = await supabase
      .from('scout_items')
      .update({ tailor_state: 'running', tailor_at: iso(now + LEASE_MS), tailor_tries: job.tailor_tries + 1 })
      .eq('id', job.id)
      // Only while it is still as it was read.
      .eq('tailor_state', job.tailor_state)
      .eq('tailor_at', job.tailor_at)
      .select('id');
    if (mine?.length) jobs.push({ ...job, tailor_tries: job.tailor_tries + 1 });
  }
  return { jobs, error: null };
}

/** One try at one job. Never throws: what went wrong is on the card. */
export async function tailorYes(supabase: SupabaseClient, job: Job) {
  const started = Date.now();
  const end = async (state: TailorState, at: number, error: string | null) => {
    const { error: e } = await supabase
      .from('scout_items')
      .update({ tailor_state: state, tailor_at: iso(at), tailor_error: error })
      .eq('id', job.id)
      .eq('tailor_state', 'running');
    if (e) log('error', 'RECON', 'state not saved', { item: job.id, state, error: e.message });
  };
  const facts = { item: job.id, tries: job.tailor_tries, waited: started - Date.parse(job.tailor_at) };
  try {
    // A worker that stops in the middle of a job over and over does not get it forever.
    if (job.tailor_tries > BACKOFF_MS.length + 1)
      throw Object.assign(new Error('RADAR was interrupted while tailoring this. Try again.'), { status: 400 });
    const { view } = await withAccount(
      supabase,
      job.user_id,
      () => overclockMatch(supabase, job.user_id, job.match_id, { scoreLater: true }),
      'tailor',
    );
    // Ready without its letter too: HACK does not need it. The card says it is missing.
    await end('ready', Date.now(), view.cover_letter ? null : 'The cover letter could not be written this time');
    log('info', 'RECON', 'ready', { ...facts, ms: Date.now() - started });
  } catch (e) {
    const error = ((e as Error).message || 'something went wrong').slice(0, 200);
    const wait = retryIn(e, job.tailor_tries);
    await end(wait === null ? 'failed' : 'queued', Date.now() + (wait ?? 0), error);
    log('warn', 'RECON', wait === null ? 'failed' : 'again', { ...facts, ms: Date.now() - started, wait, error });
  }
}

/** Jobs a stopped worker left running go back in the queue. There is one worker, so at its start none is in work. */
export const releaseYes = (supabase: SupabaseClient) =>
  supabase
    .from('scout_items')
    .update({ tailor_state: 'queued', tailor_at: iso(Date.now()) })
    .eq('tailor_state', 'running');

/** Works through the queue until `stopped()`: looks every two seconds, and every 30 before migration 049. */
export async function workYes(
  supabase: SupabaseClient,
  { stopped, nap, atOnce = AT_ONCE }: { stopped: () => boolean; nap: (ms: number) => Promise<void>; atOnce?: number },
) {
  const busy = new Set<Promise<void>>();
  let released = false;
  while (!stopped()) {
    let wait = 2_000;
    try {
      // First what the last worker left. Nothing is taken before that worked: done later, it would free our own jobs too.
      const left: PostgrestError | null = released ? null : (await releaseYes(supabase)).error;
      released = !left;
      const { jobs, error } =
        released && busy.size < atOnce ? await claim(supabase, atOnce - busy.size) : { jobs: [], error: left };
      if (error) wait = 30_000;
      if (error && !isSchemaMissing(error)) log('warn', 'RECON', 'queue not read', { error: error.message });
      for (const job of jobs) {
        const work: Promise<void> = tailorYes(supabase, job).finally(() => busy.delete(work));
        busy.add(work);
      }
    } catch (e) {
      wait = 30_000;
      log('warn', 'RECON', 'queue not read', { error: (e as Error).message });
    }
    await nap(wait);
  }
}
