// The public board list (board_import flag): about 15,800 Ashby, Greenhouse and Lever boards that
// Riley-Dorrington/job-board-aggregator (MIT) collected, pinned to one commit so the list never changes under RADAR.
// A run adds a few dozen of them to `companies` (source 'jba'), and runScrape gives them a fixed share of its reads,
// so the boards you already have keep their pace. Boards that answer 404 for a week are retired as usual (022).
import type { SupabaseClient } from '@supabase/supabase-js';
import { flagOn } from '@/lib/flags';
import { fetchJson } from './utils';

export const JBA_SHA = '1c00b9b3e67745f6402f2cb73d617b42da4dd15e';
export const JBA_SOURCE = 'jba';
const ATS = ['ashby', 'greenhouse', 'lever'] as const;
const BOARD_URL: Record<(typeof ATS)[number], (slug: string) => string> = {
  ashby: (s) => `https://jobs.ashbyhq.com/${s}`,
  greenhouse: (s) => `https://job-boards.greenhouse.io/${s}`,
  lever: (s) => `https://jobs.lever.co/${s}`,
};
const listUrl = (ats: string) =>
  `https://raw.githubusercontent.com/Riley-Dorrington/job-board-aggregator/${JBA_SHA}/data/${ats}_companies.json`;

/** Boards added per run (default 40: 8 runs a day add the whole list in about seven weeks). */
const perRun = () => Math.max(0, Number(process.env.RADAR_IMPORT_PER_RUN || 40));
/** The share of a run's reads that goes to imported boards (default a quarter). */
export const importShare = () => Math.min(0.9, Math.max(0, Number(process.env.RADAR_IMPORT_SHARE || 0.25)));

const nameOf = (slug: string) => slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Adds the next boards from the list that RADAR does not have (`have`: "provider:slug", lower case, every company
 * including retired ones, so a retired board never comes back). Stops for good once the list is in.
 */
export async function importBoards(supabase: SupabaseClient, have: Set<string>): Promise<number> {
  if (!flagOn('board_import') || !perRun()) return 0;
  const { data: state } = await supabase.from('source_state').select('notes').eq('source', JBA_SOURCE).maybeSingle();
  if ((state?.notes as { done?: boolean } | null)?.done) return 0;

  const lists = await Promise.all(
    ATS.map((ats) =>
      fetchJson<string[]>(listUrl(ats), { timeoutMs: 20_000 }).then(
        (slugs) => slugs.map((slug) => [ats, slug.trim()] as const),
        (e) => (console.error('[IMPORT]', ats, (e as Error).message), null),
      ),
    ),
  );
  if (lists.some((l) => !l)) return 0;
  // A board named by a number or a hash ("103644278", "18c78c44…") would show that as the employer: left out.
  const named = (slug: string) => !/^(\d+|[0-9a-f]{16,})$/i.test(slug);
  const left = lists
    .flatMap((l) => l ?? [])
    .filter(([ats, slug]) => slug && named(slug) && !have.has(ats + ':' + slug.toLowerCase()));

  let added = 0;
  for (const [ats, slug] of left.slice(0, perRun())) {
    const { error } = await supabase.from('companies').insert({
      name: nameOf(slug),
      careers_url: BOARD_URL[ats](slug),
      ats_provider: ats,
      ats_identifier: slug,
      category: 'Startup',
      country: 'Global',
      city: null,
      source: JBA_SOURCE,
      is_active: true,
    });
    if (error) console.error('[IMPORT]', ats + ':' + slug, error.message);
    else {
      added++;
      have.add(ats + ':' + slug.toLowerCase());
    }
  }
  if (left.length <= perRun())
    await supabase
      .from('source_state')
      .upsert({ source: JBA_SOURCE, synced_at: new Date().toISOString(), notes: { done: true } });
  if (added) console.log('[IMPORT] added', added, 'boards from the public list,', left.length - added, 'to go');
  return added;
}

/** Puts one imported board after every few of the others, so the list gets its share and never the whole run. */
export function shareReads<T extends { source?: string | null }>(companies: T[], share = importShare()): T[] {
  const imported = companies.filter((c) => c.source === JBA_SOURCE);
  if (!imported.length || !share) return share ? companies : companies.filter((c) => c.source !== JBA_SOURCE);
  const rest = companies.filter((c) => c.source !== JBA_SOURCE);
  const every = Math.max(1, Math.round((1 - share) / share));
  const out: T[] = [];
  let j = 0;
  rest.forEach((c, i) => {
    out.push(c);
    if ((i + 1) % every === 0 && j < imported.length) out.push(imported[j++]);
  });
  return [...out, ...imported.slice(j)];
}
