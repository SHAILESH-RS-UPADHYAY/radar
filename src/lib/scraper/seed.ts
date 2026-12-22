import type { SupabaseClient } from '@supabase/supabase-js';
import { COMPANY_SEEDS, MORE_ALERT_SEEDS } from './companies';
import { aiSeeds } from './ai-companies';
import { flagOn } from '@/lib/flags';

/**
 * Keeps the companies table in line with COMPANY_SEEDS: inserts missing companies and
 * updates the ATS fields of existing ones (matched by name), so fixed tokens reach an
 * already-seeded database. Companies added by hand in the DB are left alone.
 * Returns every board in the table ("provider:slug", lower case), or null when the read failed.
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
  };
  const existing: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('companies')
      .select('id, name, ats_provider, ats_identifier, careers_url, category')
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
  const taken = new Set([...existing, ...COMPANY_SEEDS].map(board));
  const named = new Set(COMPANY_SEEDS.map((s) => s.name.toLowerCase()));
  const extra = flagOn('ai_feeds')
    ? aiSeeds().filter((s) => !taken.has(board(s)) && !named.has(s.name.toLowerCase()))
    : [];
  const more = flagOn('more_sources') ? MORE_ALERT_SEEDS : [];
  const toInsert = [...COMPANY_SEEDS, ...extra, ...more].filter((s) => !byName.has(s.name.toLowerCase()));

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
  return new Set([...existing, ...toInsert].map(board));
}
