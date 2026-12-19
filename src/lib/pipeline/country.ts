// Jobs that show as "Remote" and turn out to need the right to work in another country leave Discovery and the Vault
// before you see them. The JD is read first; a Greenhouse or Lever form is read too, because most of them say it only
// there. Ashby, Workable and SmartRecruiters publish no form questions, so for those only the JD counts.

import type { SupabaseClient } from '@supabase/supabase-js';
import { readApplicationForm } from '@/lib/apply/form';
import { locatedInIndia } from '@/lib/geo/city-companies';
import { countryLimit } from '@/lib/geo/country-limit';
import { mapLimit } from '@/lib/scraper/utils';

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

/**
 * Dismisses your matches first seen since `since` that are limited to a country other than India. The reason goes to
 * the match's notes; a job you bring back with UNDO keeps that note, so it is never hidden twice.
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
    let country = countryLimit(jds.get(m.job_id) || '');
    if (!country && /^(greenhouse|lever)$/.test(j.companies.ats_provider || '')) {
      const form = await readApplicationForm({
        provider: j.companies.ats_provider,
        identifier: j.companies.ats_identifier,
        externalId: j.external_id,
        applyUrl: j.apply_url,
      });
      country = countryLimit(form.fields.map((f) => f.label).join('\n'));
    }
    return country ? { id: m.id, title: j.title, company: j.companies.name, country } : null;
  });
  const hidden = found.filter((x) => !!x);
  if (dryRun) return hidden;
  for (const country of new Set(hidden.map((h) => h.country))) {
    const { error: e } = await supabase
      .from('match_scores')
      .update({
        status: 'dismissed',
        auto_saved: false,
        status_changed_at: new Date().toISOString(),
        notes: `Hidden: needs the right to work in ${country}`,
      })
      .eq('user_id', userId)
      .in(
        'id',
        hidden.filter((h) => h.country === country).map((h) => h.id),
      );
    if (e) throw new Error('Hiding country-limited matches failed: ' + e.message);
  }
  return hidden;
}
