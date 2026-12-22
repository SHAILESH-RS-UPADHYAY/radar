// ============================
// RADAR — Company lists that are free to use, turned into discovery queue rows. Pure functions, no network.
// ============================
//   hn   "Ask HN: Who is hiring?" (official HN Algolia API): companies post their own ATS links, so no guessing.
//   hww  Hiring Without Whiteboards (github.com/poteto/hiring-without-whiteboards, MIT): ~765 companies, each with
//        its careers link and location.
//   wsm  World Startup Map (worldstartupmap.com), read with its owner's permission: about 2,200 startups funded in
//        the last 60 days, each with its website. It lists companies, not jobs.
// VC portfolio boards (Accel, Blume: Getro) are not here: Getro's terms forbid crawling, robots.txt or not.

import { placeFit } from '@/lib/geo/city-companies';
import { decodeEntities } from '@/lib/scraper/utils';
import { boardUrl, detectAts } from './ats';
import { siteDomain } from './targets';

export interface ListRow {
  source: string;
  source_ref: string;
  name: string | null;
  website: string | null;
  priority: number;
  /** Known up front on some lists, and copied to the company once its board is found. */
  city?: string | null;
  country?: string | null;
  sector?: string | null;
  funding_stage?: string | null;
}

const INDIA = /\b(india|bangalore|bengaluru|hyderabad|pune|chennai|mumbai|delhi|gurgaon|gurugram|noida|mohali)\b/i;

/** 2 when the text names one of your cities, 1 for India or remote, else 0. */
export function placePriority(text: string, cities: string[]): number {
  const t = text.toLowerCase();
  if (cities.some((c) => c.length > 2 && t.includes(c.toLowerCase()))) return 2;
  return INDIA.test(text) || /\bremote\b/i.test(text) ? 1 : 0;
}

/** One queue row per company that linked its ATS board in a "Who is hiring?" thread. */
export function hnRows(comments: { text?: string | null }[], cities: string[]): ListRow[] {
  const out = new Map<string, ListRow>();
  for (const c of comments) {
    const text = decodeEntities(c.text || '');
    const ref = detectAts(text.match(/https?:\/\/[^\s"'<>)]+/g) || []);
    if (!ref) continue;
    const key = ref.provider + ':' + ref.identifier.toLowerCase();
    if (out.has(key)) continue;
    out.set(key, {
      source: 'hn',
      source_ref: key,
      name: hnName(text, ref.identifier),
      website: boardUrl(ref),
      priority: placePriority(text, cities),
    });
  }
  return [...out.values()];
}

/** Posts open with "Company | Role | Location", but many open with a sentence: then the board's slug names it. */
export function hnName(text: string, identifier: string): string {
  const name = text
    .replace(/<[^<>]+>/g, ' ')
    .split('|')[0]
    .replace(/\(.{0,200}?\)|\*/g, ' ')
    .replace(/\s+/g, ' ')
    .split(/ is hiring\b|:| [-–—] |,/i)[0]
    .trim();
  const sentence = /\b(we|we're|our|hiring|looking|remote|onsite|partner|building)\b/i;
  if (name && name.length <= 40 && name.split(' ').length <= 5 && !sentence.test(name)) return name;
  return identifier
    .split(/[/.]/)[0]
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Hiring Without Whiteboards README lines: "- [Name](careers link) | Location | interview notes". */
export function hwwRows(readme: string, cities: string[]): ListRow[] {
  const out = new Map<string, ListRow>();
  for (const line of readme.split('\n')) {
    const m = line.match(/^\s*[-*]\s*\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)\s*\|?\s*([^|]*)/);
    if (!m) continue;
    const website = m[2].replace(/[#?].*$/, '').replace(/\/$/, '');
    const key = website.toLowerCase().replace(/^https?:\/\/(www\.)?/, '');
    if (!out.has(key))
      out.set(key, {
        source: 'hww',
        source_ref: key.slice(0, 200),
        name: m[1].trim().slice(0, 120),
        website,
        priority: placePriority(m[3], cities),
      });
  }
  return [...out.values()];
}

export interface WsmCompany {
  name?: string | null;
  domain?: string | null;
  sectors?: string[] | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  roundLabel?: string | null;
}

const LIST_OPEN = "JSON.parse('";

/**
 * World Startup Map draws its globe from a list that one of the page's scripts carries as
 * JSON.parse('{"meta":…,"companies":[…]}'). Returns the companies, or null when this script does not hold the list.
 */
export function wsmCompanies(script: string): WsmCompany[] | null {
  for (let at = script.indexOf(LIST_OPEN); at >= 0; at = script.indexOf(LIST_OPEN, at + 1)) {
    const start = at + LIST_OPEN.length;
    // The literal ends at the first quote that no backslash escapes.
    const next = /\\[\s\S]|'/g;
    next.lastIndex = start;
    let m = next.exec(script);
    while (m && m[0] !== "'") m = next.exec(script);
    if (!m) return null;
    try {
      const data = JSON.parse(script.slice(start, m.index).replace(/\\(['\\])/g, '$1'));
      if (Array.isArray(data?.companies)) return data.companies;
    } catch {
      // some other JSON.parse('…') in the bundle
    }
  }
  return null;
}

// What the owner asked for first: startups in Europe, the USA and Australia that build software or AI.
const FIRST_PLACES = ['USA', 'Europe', 'Australia', 'New Zealand'];
const SOFTWARE = new Set(['ai', 'devtools', 'enterprise', 'security', 'fintech']);

/**
 * World Startup Map companies with a website → queue rows. Priority 3 for software and AI startups in the places
 * above, 2 for the other startups there, then your cities and India as on every list.
 */
export function wsmRows(companies: WsmCompany[], cities: string[]): ListRow[] {
  const out = new Map<string, ListRow>();
  for (const c of companies) {
    const domain = siteDomain(c.domain || '');
    if (!domain || out.has(domain)) continue;
    const sectors = c.sectors || [];
    const first = placeFit(FIRST_PLACES, c.country).kind === 'city';
    const wanted = first ? (sectors.some((s) => SOFTWARE.has(s)) ? 3 : 2) : 0;
    out.set(domain, {
      source: 'wsm',
      source_ref: domain,
      name: c.name?.slice(0, 120) || null,
      website: 'https://' + domain,
      priority: Math.max(wanted, placePriority([c.city, c.region, c.country].filter(Boolean).join(', '), cities)),
      city: c.city || null,
      country: c.country || null,
      sector: sectors.join(', ') || null,
      funding_stage: c.roundLabel || null,
    });
  }
  return [...out.values()];
}
