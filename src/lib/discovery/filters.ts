/* eslint-disable @typescript-eslint/no-explicit-any */
// Where each match goes in Discovery: the main feed, MAYBE (a job abroad whose posting says nothing about a visa), or
// hidden by one named filter. Shared by /api/dashboard and scripts/discovery-filters.mts, so the counts agree.

import { belowPayFloor, isInternship } from '@/lib/vault/filters';
import { tooSeniorFor } from '@/lib/ai/matcher';
import { overMaxStored } from '@/lib/experience';
import { locatedInIndia } from '@/lib/geo/city-companies';
import type { AbroadOffer } from '@/lib/geo/sponsorship';

// Sales-track roles are skipped (owner, 2026-12-19); the card tag uses the same words.
export const SALES =
  /\b(sales|pre-?sales|account (executive|manager)|business development|bdr|sdr|customer success|partnerships?)\b/i;
export { AGE_DAYS, DEFAULT_AGE_DAYS, ageDays } from './age';

/** A match note hideCountryLimited writes: the job stays new and is listed under MAYBE with this reason. */
export const MAYBE_NOTE = 'Maybe: ';

export const HIDDEN_BY = [
  'applied',
  'ancient',
  'tooSenior',
  'overMaxYears',
  'internship',
  'belowPayFloor',
  'notAJobPage',
  'sales',
  'abroad',
  'citizensOnly',
  'remoteElsewhere',
] as const;
export type HiddenBy = (typeof HIDDEN_BY)[number];
export type Bucket = { to: 'main'; offer: AbroadOffer | null } | { to: 'maybe'; reason: string } | { to: HiddenBy };

/**
 * Where you apply (owner, 2026-12-19): remote open to anyone, and anything in India. Remote limited to another country,
 * hybrid or on-site abroad: the place it is in, else null.
 */
export function abroadPlace(
  location: string | null,
  workType: string | null,
): { remote: boolean; place: string } | null {
  const loc = String(location || '');
  if (/anywhere|worldwide|global|apac|asia/i.test(loc)) return null;
  const remote = workType === 'remote' || /remote/i.test(loc);
  const place = remote
    ? loc
        .replace(/\b(fully |100% )?remote\b/gi, ' ')
        .replace(/[-–—():,|/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : loc.trim();
  if (remote && !place) return null;
  return locatedInIndia(place) === false ? { remote, place } : null;
}

/** "On-site in Berlin, Germany, sponsorship not mentioned". */
export const maybeReason = ({ remote, place }: { remote: boolean; place: string }, workType: string | null) =>
  (remote ? `Remote, ${place} only` : `${workType === 'hybrid' ? 'Hybrid' : 'On-site'} in ${place}`) +
  ', sponsorship not mentioned';

/** A link to a site's front page is no posting (DocsDocs opened its homepage, 2026-12-19). Gmail-only jobs stay. */
export function notAJobPage(applyUrl: string): boolean {
  try {
    const u = new URL(applyUrl);
    // A hash route (careers.x.com/#/job/42) is a posting too.
    return u.hostname !== 'mail.google.com' && /^\/?$/.test(u.pathname) && !u.search && u.hash.length < 3;
  } catch {
    return true;
  }
}

/**
 * A posting only a US citizen or someone with a US security clearance can take (Spear AI, 2026-12-21): "must be a
 * U.S. citizen", "US citizenship required", "active Secret clearance", "TS/SCI". Not the equal-opportunity line that
 * lists citizenship, and not "no clearance required". Pure.
 */
export const citizensOnly = (jd: string) =>
  /\bmust be (a |an )?(u\.?s\.?|united states|american) citizen|\b(u\.?s\.?|united states|american) citizens? only\b|\b(u\.?s\.?|united states|american) citizenship\b[^.\n]{0,40}\b(required|requirement|needed|mandatory)\b|\b(require[sd]?|requiring)\b[^.\n]{0,30}\b(u\.?s\.?|united states) citizenship\b|\b(top secret|ts\/sci)\b|\b(active|current|existing|dod|government|u\.?s\.?) secret (security )?clearance\b|\bsecret (security )?clearance\b[^.\n]{0,40}\b(required|requirement|needed|must)\b|(?<!\bno )\bsecurity clearance (is )?(required|needed)\b|\b(obtain|hold|maintain)(ing)? (a |an )?(active )?(u\.?s\.? )?(government )?(secret |security )+clearance\b/i.test(
    jd,
  );

export interface Rules {
  /** Years of experience (0 for a fresher, 99 when unknown). */
  years: number;
  /** Preferences say how many years you have. */
  yearsSet: boolean;
  /** Preferences > Max experience required; null: any. */
  maxYears?: number | null;
  maxAgeMs: number;
  now: number;
  /** A role you applied to already, on any listing. */
  repeats: (m: any) => boolean;
  /** What the JD of a job abroad offers (read only for jobs abroad). */
  offers: Map<string, AbroadOffer | null>;
  /** Jobs whose JD asks for US citizenship or a clearance (read only for jobs abroad). */
  barred?: Set<string>;
}

/** Where one match goes. Applications are always kept; what you saved yourself is never hidden by a product rule. */
export function bucket(m: any, r: Rules): Bucket {
  const j = m.jobs;
  if (m.status === 'applied') return { to: 'main', offer: null };
  if (r.repeats(m)) return { to: 'applied' };
  if (m.status === 'new' && j.posted_at && r.now - Date.parse(j.posted_at) > r.maxAgeMs) return { to: 'ancient' };
  const yours = m.status === 'saved' && !m.auto_saved;
  if (!yours) {
    if (tooSeniorFor(j.experience_required, r.years, j.title)) return { to: 'tooSenior' };
    // After the check above: a job your own years rule out already stays under that count, whatever the maximum.
    if (overMaxStored(j.title, j.experience_required, r.maxYears)) return { to: 'overMaxYears' };
    if (r.yearsSet && r.years >= 1 && isInternship(j.title)) return { to: 'internship' };
    if (belowPayFloor({ job: j } as any)) return { to: 'belowPayFloor' };
    if (notAJobPage(j.apply_url)) return { to: 'notAJobPage' };
    if (SALES.test(j.title)) return { to: 'sales' };
    if (r.barred?.has(j.id)) return { to: 'citizensOnly' };
  }
  const offer = r.offers.get(j.id) ?? null;
  if (yours || offer) return { to: 'main', offer };
  // Remote, but open to one other country only: hidden, it cannot be taken from India (owner, 2026-12-21). The
  // country check writes its finding as a MAYBE note, and every such note is about a remote job.
  if (m.status === 'new' && typeof m.notes === 'string' && m.notes.startsWith(MAYBE_NOTE))
    return { to: 'remoteElsewhere' };
  const abroad = abroadPlace(j.location, j.work_type);
  if (!abroad) return { to: 'main', offer: null };
  if (m.status !== 'new') return { to: 'abroad' };
  return abroad.remote ? { to: 'remoteElsewhere' } : { to: 'maybe', reason: maybeReason(abroad, j.work_type) };
}
