/* eslint-disable @typescript-eslint/no-explicit-any */
// Read-only: how many of one user's new matches each Discovery filter hides, under the old rules (abroad hidden,
// 14 days) and the new ones (MAYBE, visa/relocation kept, the saved age window). SELECTs only, never a write.
//   npx tsx --env-file=.env.local scripts/discovery-filters.mts <user id | name>

import { createClient } from '@supabase/supabase-js';
import { appliedTo, MAIL_JOB_URL, type Applied } from '@/lib/apply/applied';
import { ALERT_SOURCE_KEYS } from '@/lib/vault/filters';
import { abroadOffer, type AbroadOffer } from '@/lib/geo/sponsorship';
import { abroadPlace, bucket, HIDDEN_BY, MAYBE_NOTE } from '@/lib/discovery/filters';
import { maxYears } from '@/lib/discovery/max-years';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});
const JOB =
  'jobs!inner(id, title, location, work_type, apply_url, employer, posted_at, is_active, experience_required, salary_min, salary_max, salary_currency, companies!inner(name, ats_provider))';

async function all(status: string, active: boolean) {
  const rows: any[] = [];
  // Discovery's own order (score, then id: migration 028's index), 500 a read, so each stays under the 8 s limit.
  for (let from = 0; ; from += 500) {
    let q = db
      .from('match_scores')
      .select(`id, score, status, auto_saved, notes, ${JOB}`)
      .eq('user_id', user)
      .eq('status', status);
    if (active) q = q.eq('jobs.is_active', true);
    const { data, error } = await q
      .order('score', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + 499);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < 500) return rows;
  }
}

let user = process.argv[2];
if (!user) throw new Error('usage: discovery-filters.mts <user id | name>');
if (!user.startsWith('user_')) {
  const { data } = await db
    .from('user_profiles')
    .select('id, full_name')
    .ilike('full_name', user + '%');
  if (data?.length !== 1) throw new Error('Name matched ' + (data?.length ?? 0) + ' users');
  user = data[0].id;
}
const { data: me } = await db
  .from('user_profiles')
  .select('experience_years, is_fresher, posting_max_age_days')
  .eq('id', user)
  .maybeSingle()
  .then((r) =>
    r.error ? db.from('user_profiles').select('experience_years, is_fresher').eq('id', user).maybeSingle() : r,
  );
const [applied, fresh] = await Promise.all([all('applied', false), all('new', true)]);
const { count: countryDismissed } = await db
  .from('match_scores')
  .select('id', { count: 'exact', head: true })
  .eq('user_id', user)
  .eq('status', 'dismissed')
  .like('notes', 'Hidden: needs the right to work in %');

const employerOf = (m: any) => m.jobs.employer || m.jobs.companies.name;
const list: Applied[] = applied.map((m) => ({
  company: employerOf(m),
  title: m.jobs.title,
  gmail: m.jobs.apply_url === MAIL_JOB_URL,
  stage: null as any,
}));
const offers = new Map<string, AbroadOffer | null>();
const abroadIds = fresh.filter((m) => abroadPlace(m.jobs.location, m.jobs.work_type)).map((m) => m.jobs.id);
for (let i = 0; i < abroadIds.length; i += 100) {
  const { data, error } = await db
    .from('jobs')
    .select('id, description, location')
    .in('id', abroadIds.slice(i, i + 100));
  if (error) throw new Error(error.message);
  for (const j of data || []) offers.set(j.id, abroadOffer(`${j.location || ''}\n${j.description || ''}`));
}
const years = me?.is_fresher ? 0 : (me?.experience_years ?? 99);
const base = {
  years,
  yearsSet: !!me && (me.is_fresher || me.experience_years != null),
  maxYears: (await maxYears(db, user)).max,
  now: Date.now(),
  repeats: (m: any) => !!appliedTo(list, employerOf(m), m.jobs.title),
};
const days = (me as any)?.posting_max_age_days ?? 14;
const tally = (rows: any[], old: boolean) => {
  const t: Record<string, number> = { main: 0, maybe: 0, visa: 0, relocation: 0 };
  for (const k of HIDDEN_BY) t[k] = 0;
  for (const m of rows) {
    const r = old
      ? bucket(
          { ...m, notes: m.notes?.startsWith(MAYBE_NOTE) ? null : m.notes },
          { ...base, maxAgeMs: 14 * 864e5, offers: new Map() },
        )
      : bucket(m, { ...base, maxAgeMs: days * 864e5, offers });
    const to = old && r.to === 'maybe' ? 'abroad' : r.to;
    t[to] += 1;
    if (r.to === 'main' && r.offer) t[r.offer] += 1;
  }
  return t;
};
for (const [label, rows] of [
  ['Discovery (job boards)', fresh.filter((m) => !ALERT_SOURCE_KEYS.includes(m.jobs.companies.ats_provider))],
  ['Your alert emails', fresh.filter((m) => ALERT_SOURCE_KEYS.includes(m.jobs.companies.ats_provider))],
] as const) {
  const before = tally(rows, true);
  const after = tally(rows, false);
  console.log(`\n${label}: ${rows.length} new matches on open jobs (age window now ${days} days)`);
  console.log('bucket'.padEnd(16), 'before'.padStart(7), 'after'.padStart(7));
  for (const k of Object.keys(after))
    console.log(k.padEnd(16), String(before[k]).padStart(7), String(after[k]).padStart(7));
}
console.log(
  `\nApplications: ${applied.length}. Dismissed by the old country check (back in MAYBE after the next cron): ${countryDismissed}`,
);

// What a wider window would bring back, and the places sent to MAYBE (most common first): the rows above, no new read.
for (const d of [7, 14, 30, 60, 120]) {
  const n = fresh.filter((m) => bucket(m, { ...base, maxAgeMs: d * 864e5, offers }).to === 'main').length;
  console.log(`window ${String(d).padStart(3)} days: ${n} in the main feed`);
}
const places = new Map<string, number>();
for (const m of fresh) {
  const a = abroadPlace(m.jobs.location, m.jobs.work_type);
  if (a) places.set(a.place, (places.get(a.place) || 0) + 1);
}
console.log(
  '\nPlaces read as abroad:',
  [...places]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 60)
    .map(([p, n]) => `${p} (${n})`)
    .join('; '),
);
const byProvider = new Map<string, number>();
for (const m of fresh)
  if (m.jobs.posted_at && Date.now() - Date.parse(m.jobs.posted_at) > 120 * 864e5)
    byProvider.set(m.jobs.companies.ats_provider, (byProvider.get(m.jobs.companies.ats_provider) || 0) + 1);
console.log('\nPosted over 120 days ago, by source:', [...byProvider].sort((a, b) => b[1] - a[1]).join('; '));
