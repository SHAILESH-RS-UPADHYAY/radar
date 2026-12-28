// Jobs that show as "Remote" and turn out to need the right to work in another country leave Discovery and the Vault
// before you see them. The JD is read first; a Greenhouse or Lever form is read too, because most of them say it only
// there. Ashby, Workable and SmartRecruiters publish no form questions, so for those only the JD counts.

import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readApplicationForm } from '@/lib/apply/form';
import { locatedInIndia } from '@/lib/geo/city-companies';
import { homeCountry } from '@/lib/discovery/home';
import { countryLimit, ownLimits } from '@/lib/geo/country-limit';
import { mapLimit } from '@/lib/scraper/utils';
import { setMatchStatus } from '@/lib/vault/vault';
import { MAYBE_NOTE } from '@/lib/discovery/filters';
import { abroadOffer } from '@/lib/geo/sponsorship';

interface Row {
  id: string;
  job_id: string;
  notes: string | null;
  first_seen_at: string;
  jobs: {
    title: string;
    external_id: string;
    location: string | null;
    apply_url: string;
    companies: { name: string; ats_provider: string | null; ats_identifier: string | null };
  };
}

/** A place that does not say where: "Remote", or nothing. One open to the world or to Asia is open to you. */
const unsaid = (location: string | null) =>
  locatedInIndia(location) === null && !/anywhere|worldwide|global|apac|asia/i.test(location || '');

const NOTE = MAYBE_NOTE + 'remote, needs the right to work in ';
/** The note older runs wrote when they dismissed a match; restoreCountryLimited moves those to MAYBE. */
const OLD_NOTE = 'Hidden: needs the right to work in ';

/**
 * Moves your matches first seen since `since` that are limited to a country other than your home to Discovery's MAYBE
 * (owner, 2026-12-20; they were dismissed before). The reason goes to the match's notes, so each is checked once. A JD
 * that offers a visa or relocation keeps the job in the main feed.
 */
export async function hideCountryLimited(
  supabase: SupabaseClient,
  userId: string,
  { since, pages = 12, dryRun = false }: { since: string; pages?: number; dryRun?: boolean },
): Promise<{ id: string; title: string; company: string; country: string }[]> {
  // Best first, 500 a read, as Discovery lists them (index of migration 028).
  // ponytail: the top 6,000 by score; a job ranked lower is checked only if its score rises within the window.
  const reads = await mapLimit([...Array(pages).keys(), 'saved' as const], 4, async (p) => {
    const q = supabase
      .from('match_scores')
      .select(
        'id, job_id, notes, first_seen_at, jobs!inner(title, external_id, location, apply_url, is_active, companies!inner(name, ats_provider, ats_identifier))',
      )
      .eq('user_id', userId)
      .eq('status', p === 'saved' ? 'saved' : 'new')
      .eq('jobs.is_active', true);
    return (p === 'saved' ? q.is('auto_saved', true) : q)
      .order('score', { ascending: false })
      .order('id', { ascending: false })
      .range(p === 'saved' ? 0 : p * 500, p === 'saved' ? 499 : p * 500 + 499);
  });
  const failed = reads.find((r) => r.error);
  if (failed) throw new Error('Reading remote matches failed: ' + failed.error!.message);
  const rows = reads
    .flatMap((r) => (r.data || []) as unknown as Row[])
    .filter((m) => !m.notes && Date.parse(m.first_seen_at) >= Date.parse(since) && unsaid(m.jobs.location));
  const home = await homeCountry(supabase, userId);
  const jds = new Map<string, string>();
  for (let i = 0; i < rows.length; i += 100) {
    const { data, error } = await supabase
      .from('jobs')
      .select('id, description')
      .in(
        'id',
        rows.slice(i, i + 100).map((m) => m.job_id),
      );
    if (error) throw new Error('Reading job descriptions failed: ' + error.message);
    for (const j of data || []) jds.set(j.id, j.description || '');
  }
  const found = await mapLimit(rows, 6, async (m) => {
    const j = m.jobs;
    if (abroadOffer(jds.get(m.job_id) || '')) return null;
    let country = countryLimit(jds.get(m.job_id) || '', home);
    if (!country && /^(greenhouse|lever)$/.test(j.companies.ats_provider || '')) {
      const form = await readApplicationForm({
        provider: j.companies.ats_provider,
        identifier: j.companies.ats_identifier,
        externalId: j.external_id,
        applyUrl: j.apply_url,
      });
      country = countryLimit(form.fields.map((f) => f.label).join('\n'), home);
    }
    return country ? { id: m.id, title: j.title, company: j.companies.name, country } : null;
  });
  const hidden = found.filter((x) => !!x);
  if (dryRun) return hidden;
  for (const country of new Set(hidden.map((h) => h.country))) {
    const { error: e } = await supabase
      .from('match_scores')
      .update({ status: 'new', auto_saved: false, notes: NOTE + country })
      .eq('user_id', userId)
      .in(
        'id',
        hidden.filter((h) => h.country === country).map((h) => h.id),
      );
    if (e) throw new Error('Moving country-limited matches to MAYBE failed: ' + e.message);
  }
  return hidden;
}

/** After you move: the jobs this check put under MAYBE for needing the right to work in your new country come back. */
export async function freeCountryLimited(supabase: SupabaseClient, userId: string, home: string): Promise<void> {
  const notes = ownLimits(home).flatMap((country) => [NOTE + country, MAYBE_NOTE + OLD_NOTE + country]);
  if (!notes.length) return;
  const { error } = await supabase
    .from('match_scores')
    .update({ notes: null })
    .eq('user_id', userId)
    .eq('status', 'new')
    .in('notes', notes);
  if (error) console.error('[HOME] jobs of the new country stay under MAYBE:', error.message);
}

/**
 * You moved. The jobs limited to your new country come back now. The ones limited to another country, the one you left
 * as well, go to MAYBE once the reply is out: every remote job of yours is read again, and that takes a while.
 */
export async function movedHome(supabase: SupabaseClient, userId: string, home: string): Promise<void> {
  await freeCountryLimited(supabase, userId, home);
  after(() =>
    hideCountryLimited(supabase, userId, { since: new Date(0).toISOString() }).catch((e) =>
      console.error('[HOME] jobs of the old country stay:', userId, e instanceof Error ? e.message : e),
    ),
  );
}

/**
 * Brings back the matches older runs dismissed for a country limit, into MAYBE: the status goes back to new through the
 * Vault's own move, and the note names MAYBE and keeps the old reason ("Maybe: Hidden: needs the right to work in X"),
 * so these rows can be found again. Matches you dismissed yourself stay dismissed: one you brought back with UNDO
 * kept the old note, so a dismissal long after the job was first seen is taken as yours.
 * ponytail: "long after" is 2 days (the cron checks jobs first seen in the last day); a hand dismissal inside that
 * window comes back once, and a second dismissal keeps it away (its note then starts with Maybe).
 */
export async function restoreCountryLimited(supabase: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await supabase
    .from('match_scores')
    .select('id, notes, first_seen_at, status_changed_at')
    .eq('user_id', userId)
    .eq('status', 'dismissed')
    .like('notes', OLD_NOTE + '%')
    .limit(1000);
  if (error) throw new Error('Reading country-limited matches failed: ' + error.message);
  const rows = (
    (data || []) as { id: string; notes: string; first_seen_at: string; status_changed_at: string | null }[]
  ).filter(
    (r) => !r.status_changed_at || Date.parse(r.status_changed_at) - Date.parse(r.first_seen_at) < 2 * 86_400_000,
  );
  // The ids go in the request URL: 100 at a time, as the dashboard reads them.
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const ids = chunk.map((r) => r.id);
    const moved = await setMatchStatus(supabase, userId, ids, 'new');
    if (moved.error) throw new Error('Restoring country-limited matches failed: ' + moved.error);
    for (const note of new Set(chunk.map((r) => r.notes))) {
      const { error: e } = await supabase
        .from('match_scores')
        .update({ notes: MAYBE_NOTE + note })
        .eq('user_id', userId)
        .eq('notes', note)
        .in('id', ids);
      if (e) throw new Error('Noting restored matches failed: ' + e.message);
    }
  }
  return rows.length;
}
