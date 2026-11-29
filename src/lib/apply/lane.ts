// Who applies to a job: RADAR's extension fills these ATS forms end to end; everything else needs you
// (a board account, a Workday login, or a careers site RADAR has not learned).

export type Lane = 'auto' | 'you';
export type Via = 'ATS' | 'INDEED' | 'LINKEDIN' | 'WORKDAY' | 'BOARD' | 'SITE';

const AUTO_HOST = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com)$/i;
const BOARD =
  /(^|\.)(naukri\.com|foundit\.in|instahyre\.com|cutshort\.io|jooble\.org|arbeitnow\.[a-z.]+|himalayas\.app|jobicy\.com|4dayweek\.io|themuse\.com|remoteok\.com|remotive\.com|weworkremotely\.com|workingnomads\.com|hasjob\.co|wellfound\.com|glassdoor\.[a-z.]+|ycombinator\.com)$/i;

const host = (u: string | null | undefined) => {
  try {
    return u ? new URL(u).hostname : '';
  } catch {
    return '';
  }
};

/** The URL RADAR would open: the employer's own posting when a board job was resolved to one. */
export const applyUrl = (job: { resolved_url?: string | null; form_url?: string | null; apply_url: string }) =>
  job.resolved_url || job.form_url || job.apply_url;

export function applyLane(job: Parameters<typeof applyUrl>[0]): { lane: Lane; via: Via } {
  const h = host(applyUrl(job));
  if (AUTO_HOST.test(h)) return { lane: 'auto', via: 'ATS' };
  const via: Via = /(^|\.)indeed\./i.test(h)
    ? 'INDEED'
    : /(^|\.)linkedin\.com$/i.test(h)
      ? 'LINKEDIN'
      : /myworkdayjobs\.com$|workday\.com$/i.test(h)
        ? 'WORKDAY'
        : BOARD.test(h)
          ? 'BOARD'
          : 'SITE';
  return { lane: 'you', via };
}

/** One posting however it is linked: host + path, no query, hash, trailing slash or "/apply" step. */
export function postingKey(url: string | null | undefined): string | null {
  try {
    const u = new URL(url || '');
    return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/(apply|application)?\/?$/i, '')).toLowerCase();
  } catch {
    return null;
  }
}

/** Every key a job is reachable by (its board link, its form, the employer posting it resolved to). */
export const postingKeys = (job: { resolved_url?: string | null; form_url?: string | null; apply_url: string }) =>
  [job.resolved_url, job.form_url, job.apply_url].map(postingKey).filter((k): k is string => !!k);
