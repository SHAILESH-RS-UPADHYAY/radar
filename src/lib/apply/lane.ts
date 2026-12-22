// Who applies to a job: RADAR's extension fills these ATS forms end to end; everything else needs you
// (a board account, a Workday login, or a careers site RADAR has not learned).

export type Lane = 'auto' | 'you';
export type Via = 'ATS' | 'INDEED' | 'LINKEDIN' | 'WORKDAY' | 'BOARD' | 'SITE';

const AUTO_HOST = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com)$/i;
const BOARD =
  /(^|\.)(naukri\.com|foundit\.in|instahyre\.com|cutshort\.io|jooble\.org|arbeitnow\.[a-z.]+|himalayas\.app|jobicy\.com|4dayweek\.io|themuse\.com|remoteok\.com|remotive\.com|weworkremotely\.com|workingnomads\.com|hasjob\.co|iimjobs\.com|shine\.com|wellfound\.com|glassdoor\.[a-z.]+|ycombinator\.com)$/i;

const host = (u: string | null | undefined) => {
  try {
    return u ? new URL(u).hostname : '';
  } catch {
    return '';
  }
};

/** A job RADAR knows only from a Gmail "thank you for applying" mail: its stored link is the inbox, not a posting. */
export const MAIL_ONLY = /^https:\/\/mail\.google\.com\//;

/**
 * The posting to open for a job: the employer's own page when RADAR resolved one; for a job known only from Gmail, a
 * search for the posting (the mail itself stays one hover away on the OPS card).
 */
export const postingUrl = (job: {
  resolved_url?: string | null;
  apply_url: string;
  title: string;
  company: { name: string };
}) => {
  if (job.resolved_url) return job.resolved_url;
  if (!MAIL_ONLY.test(job.apply_url)) return job.apply_url;
  const title = job.title.replace(/^['"‘’“”]+|['"‘’“”]+$/g, '');
  return 'https://www.google.com/search?q=' + encodeURIComponent(`${job.company.name} ${title} job`);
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

/** Applying there needs an account (Workday, job boards): kept out of GHOST and tagged LOGIN NEEDED on its card. */
export const needsLogin = (job: Parameters<typeof applyUrl>[0]) => ['WORKDAY', 'BOARD'].includes(applyLane(job).via);

// Query parameters that name the posting itself (Greenhouse embed token, ?gh_jid= and ?ashby_jid= on a company's own
// page, Indeed jk, Taleo and Paycom job, UKG opportunityId, SuccessFactors…); the rest is tracking. One missing here
// makes every job of that site look like the same posting.
const ID_PARAMS = [
  ...['for', 'token', 'gh_jid', 'ashby_jid', 'jk', 'vjk', 'id', 'job', 'jobid', 'job_id', 'currentjobid'],
  ...['opportunityid', 'career_job_req_id'],
];

/**
 * One posting however it is linked: host + path without a trailing slash or "/apply" step, plus the query parameters
 * that identify the job. A Greenhouse embed (?for=x&token=1) and its board page (/x/jobs/1) are the same posting.
 * A mail link is never a posting.
 */
export function postingKey(url: string | null | undefined): string | null {
  try {
    const u = new URL(url || '');
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (/(^|\.)mail\.google\.com$/.test(host)) return null;
    const q = new Map([...u.searchParams].map(([k, v]) => [k.toLowerCase(), v]));
    if (/greenhouse\.io$/.test(host)) {
      const board = u.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/);
      if (q.get('for') && q.get('token')) return `greenhouse/${q.get('for')}/${q.get('token')}`.toLowerCase();
      if (board) return `greenhouse/${board[1]}/${board[2]}`.toLowerCase();
    }
    // Jobs by Workable links a posting with or without its title after the id ("/view/<id>/remote-ai-engineer-…").
    const listing = host === 'jobs.workable.com' && u.pathname.match(/^\/view\/([^/]+)/);
    if (listing) return `${host}/view/${listing[1]}`.toLowerCase();
    const ids = ID_PARAMS.filter((k) => q.get(k)).map((k) => `${k}=${q.get(k)}`);
    const path = u.pathname.replace(/\/(apply|application)?\/?$/i, '');
    return (host + path + (ids.length ? '?' + ids.join('&') : '')).toLowerCase();
  } catch {
    return null;
  }
}

/** Every key a job is reachable by (its board link, its form, the employer posting it resolved to). */
export const postingKeys = (job: { resolved_url?: string | null; form_url?: string | null; apply_url: string }) =>
  [job.resolved_url, job.form_url, job.apply_url].map(postingKey).filter((k): k is string => !!k);
