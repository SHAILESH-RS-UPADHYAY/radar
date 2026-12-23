import type { SupabaseClient } from '@supabase/supabase-js';
import { COMPANY_SEEDS, MORE_ALERT_SEEDS } from './companies';
import { aiSeeds } from './ai-companies';
import { JBA_SOURCE } from './board-import';
import { flagOn } from '@/lib/flags';

/**
 * Keeps the companies table in line with COMPANY_SEEDS: inserts missing companies and
 * updates the ATS fields of existing ones (matched by name), so fixed tokens reach an
 * already-seeded database. Companies added by hand in the DB are left alone.
 * A seed whose board is already in the table under another name gets no second row: both would be read, and every
 * job of that board would be stored twice. If that row came from the public list ("Riotgames"), or was retired, it
 * becomes the seed.
 * Returns every board in the table ("provider:slug", lower case, and a part of a board under the whole board's name
 * too), or null when the read failed.
 */
export async function ensureCompaniesSeeded(supabase: SupabaseClient): Promise<Set<string> | null> {
  // Paged: a read stops at 1,000 rows, and discovery adds thousands of companies. Missing a seed here
  // would insert it again on every run.
  type Row = {
    id: string;
    name: string;
    ats_provider: string;
    ats_identifier: string | null;
    careers_url: string;
    category: string;
    source: string | null;
    is_active: boolean | null;
  };
  const existing: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('companies')
      .select('id, name, ats_provider, ats_identifier, careers_url, category, source, is_active')
      .order('created_at', { ascending: true })
      .range(from, from + 999);
    if (error) {
      console.error('[SEED] Read failed:', error.message);
      return null;
    }
    existing.push(...((data || []) as Row[]));
    if (!data || data.length < 1000) break;
  }

  // First row wins, so a later company with a seed's name never shadows the seed.
  const byName = new Map<string, Row>();
  for (const row of existing) if (!byName.has(row.name.toLowerCase())) byName.set(row.name.toLowerCase(), row);
  // The AI company list (ai_feeds flag) only adds boards: a company already in the table is never changed by it.
  const board = (r: { ats_provider: string; ats_identifier: string | null }) =>
    r.ats_provider + ':' + (r.ats_identifier || '').toLowerCase();
  // "smartrecruiters:deliveryhero?country=ae" is a part of the board "smartrecruiters:deliveryhero".
  const whole = (r: Parameters<typeof board>[0]) => board(r).split('?')[0];
  const both = (r: Parameters<typeof board>[0]) => [board(r), whole(r)];
  const taken = new Set([...existing, ...COMPANY_SEEDS].flatMap(both));
  const named = new Set(COMPANY_SEEDS.map((s) => s.name.toLowerCase()));
  const extra = flagOn('ai_feeds')
    ? aiSeeds().filter((s) => !taken.has(board(s)) && !named.has(s.name.toLowerCase()))
    : [];
  const more = flagOn('more_sources') ? MORE_ALERT_SEEDS : [];
  // The row that holds a board: one that is read, when there is one, before a retired one.
  const retired = (r: Row) => r.is_active === false;
  const boards = new Map<string, Row>();
  for (const row of existing) {
    const holder = boards.get(whole(row));
    if (row.ats_identifier && (!holder || (retired(holder) && !retired(row)))) boards.set(whole(row), row);
  }
  const unnamed = [...COMPANY_SEEDS, ...extra, ...more].filter((s) => !byName.has(s.name.toLowerCase()));
  // A retired row reads nothing. One with the seed's own board is taken over below. One with another part of the
  // board stays as it is, and the seed gets its row: until 2026-12-23 such a seed was never added and never read.
  const toInsert = unnamed.filter((s) => {
    const holder = s.ats_identifier ? boards.get(whole(s)) : undefined;
    return !holder || (retired(holder) && board(holder) !== board(s));
  });

  // The public list names a board after its address. The seed gives it its name and place, and source null moves
  // it from the list's share of the reads to every run. A part of a board never takes over the whole board.
  // A row retired after a week of 404s is read again, whatever added it: the seed's board answered when it was added,
  // and a board that is still gone is retired by the same rule at the next run.
  for (const s of unnamed) {
    const row = s.ats_identifier ? boards.get(whole(s)) : undefined;
    if (!row || board(row) !== board(s) || (row.source !== JBA_SOURCE && !retired(row))) continue;
    const { error: adoptErr } = await supabase
      .from('companies')
      .update({
        name: s.name,
        careers_url: s.careers_url,
        category: s.category,
        country: s.country,
        city: s.city,
        source: null,
        is_active: true,
      })
      .eq('id', row.id);
    if (adoptErr) console.error('[SEED] Rename failed for', s.name + ':', adoptErr.message);
    else console.log('[SEED]', row.name, 'is', s.name, 'now');
  }

  // One row at a time: a seed whose provider needs a newer migration is rejected alone instead of
  // taking every other new seed down with it (a batch insert is all-or-nothing).
  let inserted = 0;
  for (const s of toInsert) {
    const { error: insertErr } = await supabase.from('companies').insert({
      name: s.name,
      logo_url: s.logo_url,
      careers_url: s.careers_url,
      ats_provider: s.ats_provider,
      ats_identifier: s.ats_identifier,
      category: s.category,
      country: s.country,
      city: s.city,
      is_active: true,
    });
    // 23514: the table's list of sources does not know this one yet. Its migration adds it; until then that is
    // no error, and one line a run is enough.
    if (insertErr?.code === '23514')
      console.warn('[SEED]', s.name, 'waits for its migration (source', s.ats_provider + ')');
    else if (insertErr) console.error('[SEED] Insert failed for', s.name + ':', insertErr.message);
    else inserted++;
  }
  if (inserted) console.log('[SEED] Inserted', inserted, 'companies');

  for (const s of COMPANY_SEEDS) {
    const row = byName.get(s.name.toLowerCase());
    if (!row) continue;
    if (
      row.ats_provider === s.ats_provider &&
      row.ats_identifier === s.ats_identifier &&
      row.careers_url === s.careers_url &&
      row.category === s.category
    )
      continue;
    const { error: updErr } = await supabase
      .from('companies')
      .update({
        ats_provider: s.ats_provider,
        ats_identifier: s.ats_identifier,
        careers_url: s.careers_url,
        category: s.category,
      })
      .eq('id', row.id);
    if (updErr) console.error('[SEED] Update failed for', s.name + ':', updErr.message);
  }
  return new Set([...existing, ...toInsert].flatMap(both));
}
