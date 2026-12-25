// Where an application came from (RADAR, Gmail, you) and the site it went through: the words and filters of C2 · OPS.
// Pure, for the browser and the server.
import type { MatchedJob } from '@/components/dashboard/types';
import { applyLane, applyUrl, MAIL_ONLY } from './lane';

export const SOURCES = ['radar', 'gmail', 'manual'] as const;
export type Source = (typeof SOURCES)[number];
export const PLATFORMS = ['linkedin', 'yc', 'careers', 'indeed', 'naukri', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];

const SITES: [Platform, RegExp][] = [
  ['linkedin', /(^|\.)linkedin\.com$/i],
  // Not news.ycombinator.com: a Hacker News thread is a job board of its own.
  ['yc', /(^|\.)workatastartup\.com$|^(www\.)?ycombinator\.com$/i],
  ['indeed', /(^|\.)indeed\.[a-z.]+$/i],
  ['naukri', /(^|\.)naukri\.com$/i],
];
/** The site a mail speaks for, by its subject and sender. */
const SENDERS: [Platform, RegExp][] = [
  ['linkedin', /linkedin/i],
  ['yc', /work at a startup|y combinator/i],
  ['indeed', /\bindeed\b/i],
  ['naukri', /naukri/i],
  ['other', /wellfound|angellist|instahyre|cutshort|foundit|glassdoor|jungle|hirist|internshala/i],
];

/** The site an application went through: what the outreach log says, else its link, else the mail that spoke of it. */
export function platformOf(m: MatchedJob): Platform {
  if (m.apply_kind === 'linkedin_apply') return 'linkedin';
  if (m.apply_kind === 'yc_apply') return 'yc';
  if (m.apply_kind === 'careers_apply') return 'careers';
  const url = applyUrl(m.job);
  if (MAIL_ONLY.test(url)) {
    // ponytail: reads the five newest mails; store the platform if a longer thread ever hides its receipt.
    const mails = (m.events ?? []).filter((e) => e.source === 'gmail').map((e) => e.summary);
    const named = SENDERS.find(([, re]) => mails.some((s) => re.test(s)));
    // An employer that writes itself was applied to on its own page.
    return named?.[0] ?? (mails.length ? 'careers' : 'other');
  }
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  const site = SITES.find(([, re]) => re.test(host));
  if (site) return site[0];
  return !host || applyLane(m.job).via === 'BOARD' ? 'other' : 'careers';
}

export interface SourcePick {
  source: Source | null;
  platform: Platform | null;
}
export const ANY_SOURCE: SourcePick = { source: null, platform: null };

/** One marked applied in the page a moment ago has no source yet: RADAR's. */
const sourceOf = (m: MatchedJob): Source => m.source ?? 'radar';
/** By its first source, so the three add up to all of them. */
export const cameFrom = (m: MatchedJob, pick: SourcePick) =>
  (!pick.source || sourceOf(m) === pick.source) && (!pick.platform || platformOf(m) === pick.platform);

/** How many applications each chip would show with the other filter as it is. */
export function sourceCounts(applied: MatchedJob[], pick: SourcePick) {
  const count = (p: SourcePick) => applied.filter((m) => cameFrom(m, p)).length;
  return {
    all: count({ ...pick, source: null }),
    source: Object.fromEntries(SOURCES.map((s) => [s, count({ ...pick, source: s })])) as Record<Source, number>,
    platform: Object.fromEntries(PLATFORMS.map((p) => [p, count({ ...pick, platform: p })])) as Record<
      Platform,
      number
    >,
  };
}
