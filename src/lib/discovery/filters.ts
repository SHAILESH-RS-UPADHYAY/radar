/* eslint-disable @typescript-eslint/no-explicit-any */
// Where each match goes in Discovery: the main feed, MAYBE (a job abroad whose posting says nothing about a visa), or
// hidden by one named filter. Shared by /api/dashboard and scripts/discovery-filters.mts, so the counts agree.

import { belowPayFloor, isInternship } from '@/lib/vault/filters';
import { tooSeniorFor } from '@/lib/ai/matcher';
import { overMaxStored, requiredYears } from '@/lib/experience';
import { locatedIn, openTo, otherRegion, placeFit } from '@/lib/geo/city-companies';
import type { AbroadOffer } from '@/lib/geo/sponsorship';
import { requiredLanguages } from '@/lib/vault/posting-guard';

// Sales-track roles are skipped (owner, 2026-12-19); the card tag uses the same words.
export const SALES =
  /\b(sales|pre-?sales|account (executive|manager)|business development|bdr|sdr|customer success|partnerships?)\b/i;
export { AGE_DAYS, DEFAULT_AGE_DAYS, ageDays } from './age';

/** A match note hideCountryLimited writes: the job stays new and is listed under MAYBE with this reason. */
export const MAYBE_NOTE = 'Maybe: ';
/** The match note of a MAYBE job you moved to the main feed yourself. RADAR still never saves it for you. */
export const BROUGHT_BACK = 'You brought it back from MAYBE';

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
export type Bucket =
  | { to: 'main'; offer: AbroadOffer | null; back?: string }
  | { to: 'maybe'; reason: string; low?: boolean }
  | { to: HiddenBy };

/**
 * Where you apply (owner, 2026-12-19): remote open to anyone, and anything in your home country (`home`, see homeOf;
 * India unless the account says another). Remote limited to another country, hybrid or on-site abroad: the place it
 * is in, else null.
 */
export function abroadPlace(
  location: string | null,
  workType: string | null,
  home = 'india',
): { remote: boolean; place: string } | null {
  const loc = String(location || '');
  // The pattern for India is the one of 2026-12-19, kept as it was so that no job of today changes lane.
  if (home === 'india' ? /anywhere|worldwide|global|apac|asia/i.test(loc) : openTo(home, loc)) return null;
  const remote = workType === 'remote' || /remote/i.test(loc);
  const place = remote
    ? loc
        .replace(/\b(fully |100% )?remote\b/gi, ' ')
        .replace(/[-–—():,|/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : loc.trim();
  if (remote && !place) return null;
  // "APAC" names no place for India, which is in it. For another home it is a region that leaves the home out.
  if (home !== 'india' && otherRegion(home, loc)) return { remote, place };
  return locatedIn(home, place) === false ? { remote, place } : null;
}

/**
 * A job in a place the person picked themselves in Preferences ("USA", "Europe", "Dubai"). "Worldwide" and "Remote"
 * pick no place. Called for jobs abroad only. Pure.
 */
export const pickedAbroad = (places: string[], location: string | null, workType: string | null) =>
  placeFit(places, location, workType).kind === 'city';

/** "On-site in Berlin, Germany, sponsorship not mentioned", or with what the JD says in place of the last part. */
export const maybeReason = (
  { remote, place }: { remote: boolean; place: string },
  workType: string | null,
  why = 'sponsorship not mentioned',
) => (remote ? `Remote, ${place} only` : `${workType === 'hybrid' ? 'Hybrid' : 'On-site'} in ${place}`) + ', ' + why;

/** The top of a years range a job may ask for before it is pushed down (owner, 2026-12-24). */
const MOST_YEARS = 4;

// The employer will not sponsor, or takes only people who may work there already.
const NO_SPONSOR =
  /\b(?:no|not|unable to|cannot|can't|won't|do not|does not|will not)\b[^.\n]{0,40}\bsponsor|\bwithout (?:visa |employer |company )?sponsorship\b|\b(?:must|need to|should) (?:already )?(?:have|hold|possess)\b[^.\n]{0,30}\bright to work\b|\b(?:existing|valid|current|full|unrestricted) right to work\b|\bmust be (?:legally )?(?:authori[sz]ed|eligible|entitled|permitted) to work\b|\b(?:eu|eea|uk|gcc|saudi|emirati|uae|qatari|kuwaiti) (?:citizens?|nationals?) only\b/i;

/**
 * Why a job abroad goes to the bottom of MAYBE, or null: its JD says no sponsorship, or asks for a language that is
 * not among `spoken` (lowercase), or asks for a range of years that ends above four. A question ("Do you need sponsorship?") says nothing. The job is still listed, with
 * this as its reason, so it can be opened and applied to all the same. Pure.
 */
export function pushedDown(jd: string, title = '', spoken: string[] = ['english'], mine = 0): string | null {
  const text = jd.replace(/[’‘]/g, "'");
  if (text.split(/(?<=[\n.!?;•])/).some((s) => !s.trim().endsWith('?') && NO_SPONSOR.test(s)))
    return 'says no sponsorship';
  const asked = requiredLanguages(text).filter((l) => !spoken.includes(l));
  if (asked.length) return 'asks for ' + asked.map((l) => l[0].toUpperCase() + l.slice(1)).join(' and ');
  // "3–6 yrs": a range that ends above four years is written for someone further on, whatever it starts at.
  const range = requiredYears(title, jd).text;
  const top = Number(/[–-]\s*(\d+)/.exec(range || '')?.[1] ?? 0);
  // The range may end three years above your own: four for someone a year in, twelve for someone nine years in.
  return top > Math.max(MOST_YEARS, mine + 3) ? 'asks for ' + range : null;
}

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
  /** Why a job abroad is pushed down (pushedDown), by job id. */
  down?: Map<string, string>;
  /** The account chose a sales-track role (Sales, Customer Success): those titles are not hidden for it. */
  sales?: boolean;
  /** The account's home country (homeOf); India when left out. */
  home?: string;
  /** The places in Preferences. A job abroad in one of them is in the main feed, unless a reason pushes it down. */
  picked?: string[];
}

/** Where one match goes. Applications are always kept; what you saved yourself is never hidden by a product rule. */
export function bucket(m: any, r: Rules): Bucket {
  const j = m.jobs;
  if (m.status === 'applied') return { to: 'main', offer: null };
  if (r.repeats(m)) return { to: 'applied' };
  if (m.status === 'new' && j.posted_at && r.now - Date.parse(j.posted_at) > r.maxAgeMs) return { to: 'ancient' };
  const yours = m.status === 'saved' && !m.auto_saved;
  const home = r.home ?? 'india';
  if (!yours) {
    if (tooSeniorFor(j.experience_required, r.years, j.title)) return { to: 'tooSenior' };
    // After the check above: a job your own years rule out already stays under that count, whatever the maximum.
    if (overMaxStored(j.title, j.experience_required, r.maxYears)) return { to: 'overMaxYears' };
    if (r.yearsSet && r.years >= 1 && isInternship(j.title)) return { to: 'internship' };
    // The floor is in rupees: it holds for a home in India only.
    if (home === 'india' && belowPayFloor({ job: j } as any)) return { to: 'belowPayFloor' };
    if (notAJobPage(j.apply_url)) return { to: 'notAJobPage' };
    if (!r.sales && SALES.test(j.title)) return { to: 'sales' };
    if (home !== 'usa' && r.barred?.has(j.id)) return { to: 'citizensOnly' };
  }
  const offer = r.offers.get(j.id) ?? null;
  const why = r.down?.get(j.id);
  // A visa on offer keeps a job in the feed, unless it also asks for a language you do not speak.
  if (yours || (offer && !why)) return { to: 'main', offer };
  // Remote, but open to one other country only: hidden, it cannot be taken from India (owner, 2026-12-21). The
  // country check writes its finding as a MAYBE note, and every such note is about a remote job.
  if (m.status === 'new' && typeof m.notes === 'string' && m.notes.startsWith(MAYBE_NOTE))
    return { to: 'remoteElsewhere' };
  const abroad = abroadPlace(j.location, j.work_type, home);
  if (!abroad) return { to: 'main', offer: null };
  if (!why && r.picked && pickedAbroad(r.picked, j.location, j.work_type)) return { to: 'main', offer: null };
  if (m.status !== 'new') return { to: 'abroad' };
  if (abroad.remote) return { to: 'remoteElsewhere' };
  const reason = maybeReason(abroad, j.work_type, why);
  if (m.notes === BROUGHT_BACK) return { to: 'main', offer: null, back: reason };
  return why ? { to: 'maybe', reason, low: true } : { to: 'maybe', reason };
}
