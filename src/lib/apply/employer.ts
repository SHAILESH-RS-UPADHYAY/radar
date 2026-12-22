// A job found on a board (Indeed, LinkedIn, 4dayweek…) whose own Apply needs an account there: the same role is
// usually on the employer's ATS, where RADAR can fill it. Look the company up on the public Greenhouse, Lever and
// Ashby job-board APIs and pick the posting with the same title.

/** Board hosts whose Apply is not a form RADAR may fill. */
export const BOARD_HOST =
  /(^|\.)(indeed\.[a-z.]+|linkedin\.com|naukri\.com|foundit\.in|instahyre\.com|cutshort\.io|adzuna\.[a-z.]+|jooble\.org|arbeitnow\.[a-z.]+|himalayas\.app|jobicy\.com|4dayweek\.io|themuse\.com|remoteok\.com|remotive\.com|weworkremotely\.com|workingnomads\.com|hasjob\.co|wellfound\.com|glassdoor\.[a-z.]+)$/i;

/** An ATS board's front page, no job on it: an HN post linked "jobs.ashbyhq.com/reducto?utm_source=…" (2026-12-10). */
const ATS_HOST = /^(jobs\.ashbyhq\.com|jobs\.(eu\.)?lever\.co|(job-)?boards(\.eu)?\.greenhouse\.io)$/i;

export const isBoardUrl = (url: string) => {
  try {
    const u = new URL(url);
    return (
      BOARD_HOST.test(u.hostname) || (ATS_HOST.test(u.hostname) && u.pathname.split('/').filter(Boolean).length === 1)
    );
  } catch {
    return false;
  }
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.{0,200}?\)|\[.{0,200}?\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Board names to try for a company: "Bloomreach" → bloomreach; "Logic Monitor Inc." → logicmonitor, logic-monitor. */
export function slugsFor(company: string): string[] {
  const base = norm(company)
    .replace(/\b(inc|llc|ltd|limited|pvt|private|corp|corporation|co|gmbh|technologies|technology|labs|hq)\b/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!base.length) return [];
  return [...new Set([base.join(''), base.join('-'), base[0]])].filter((s) => s.length >= 3);
}

/** How alike two titles are, 0–1: exact after normalising is 1, else shared words over all words. */
export function titleScore(a: string, b: string): number {
  // "ML Engineer" on HN is Reducto's "Machine Learning Engineer".
  const words = (s: string) =>
    norm(s)
      .replace(/\bml\b/g, 'machine learning')
      .replace(/\bswe\b/g, 'software engineer');
  const x = words(a);
  const y = words(b);
  if (x === y) return 1;
  const wa = new Set(x.split(' '));
  const wb = new Set(y.split(' '));
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared / new Set([...wa, ...wb]).size;
}

interface Posting {
  title: string;
  url: string;
}

type Get = (url: string) => Promise<unknown>;

const getJson: Get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
  return res.ok ? res.json() : null;
};

async function boardPostings(slug: string, get: Get): Promise<Posting[]> {
  const [gh, lever, ashby] = await Promise.all([
    get(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`).catch(() => null),
    get(`https://api.lever.co/v0/postings/${slug}?mode=json`).catch(() => null),
    get(`https://api.ashbyhq.com/posting-api/job-board/${slug}`).catch(() => null),
  ]);
  const out: Posting[] = [];
  // Greenhouse's absolute_url is often the company's own page (?gh_jid=): use the board URL RADAR knows how to read.
  for (const j of (gh as { jobs?: { id: number; title: string }[] })?.jobs || [])
    out.push({ title: j.title, url: `https://job-boards.greenhouse.io/${slug}/jobs/${j.id}` });
  if (Array.isArray(lever))
    for (const j of lever as { text: string; hostedUrl: string }[]) out.push({ title: j.text, url: j.hostedUrl });
  for (const j of (ashby as { jobs?: { title: string; jobUrl: string }[] })?.jobs || [])
    out.push({ title: j.title, url: j.jobUrl });
  return out;
}

/** The employer's own posting for this role, or null when no board has a close enough title. */
export async function findEmployerPosting(company: string, title: string, get: Get = getJson): Promise<string | null> {
  let best: Posting | null = null;
  let score = 0;
  for (const slug of slugsFor(company)) {
    for (const p of await boardPostings(slug, get)) {
      const s = titleScore(title, p.title);
      if (s > score) [best, score] = [p, s];
    }
    if (score === 1) break;
  }
  // ponytail: title match only, so two same-titled roles in different cities pick the first; add location when it bites.
  return best && score >= 0.75 ? best.url : null;
}
