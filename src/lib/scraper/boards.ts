/* eslint-disable @typescript-eslint/no-explicit-any */

// ============================
// RADAR — Job-board sources (many employers per source)
// ============================
// Each of these is a free public feed. The real employer is stored in `employer`.
//   hackernews  "Ask HN: Who is hiring?" (this month and last), one job per role named, via the official Algolia HN API
//   remotive    remotive.com/api — ToS: link back to Remotive, don't hammer (a few calls a day)
//   remoteok    remoteok.com/api — ToS: credit Remote OK and link to the job URL
//   arbeitnow   arbeitnow.com/api/job-board-api
//   himalayas   himalayas.app/jobs/api
//   fourdayweek  4dayweek.io/api/v2 — free, public, no key; asks for a link back: every job links to its page there
//   jobicy      jobicy.com/api/v2 — ToS: keep Jobicy as the source, link its canonical job URL, at most hourly
//   jooble      jooble.org/api — official API, needs JOOBLE_API_KEY; descriptions are snippets
//   weworkremotely  weworkremotely.com category RSS (robots.txt allows it); link back to the WWR listing
//   workingnomads   workingnomads.com/api/exposed_jobs (robots.txt allows everything); link back to Working Nomads
//   workablejobs    jobs.workable.com/api/v1/jobs, the search behind Workable's public board (robots.txt leaves it open);
//                   every employer that hires through Workable, read by country, each job linked to its page there
//   indeed_email / linkedin_email / wttj_email / opentrain_email / iimjobs_email / shine_email   your own job-alert emails, through the read-only Gmail link

import { createHash } from 'node:crypto';
import { anyoneHas } from '@/lib/user-flags';
import { createServerClient } from '@/lib/supabase/client';
import { splitList } from '@/lib/resume/profile';
import { cityAliases } from '@/lib/geo/city-companies';
import { scrapeAlertEmails } from './alert-email';
import { runJsearch, searchWith } from './jsearch';
import {
  decodeEntities,
  fetchJson,
  finalizeJob,
  htmlToText,
  isRelevantTitle,
  jobKey,
  parseSalaryRange,
  salaryIn,
  searchTerms,
  splitEnvList,
  toIso,
  xmlTag,
  fetchText,
  type ScrapedJob,
} from './utils';

export { BOARD_PROVIDERS } from '@/types';

export async function scrapeBoard(provider: string): Promise<ScrapedJob[]> {
  switch (provider) {
    case 'hackernews':
      return scrapeHackerNews();
    case 'remotive':
      return scrapeRemotive();
    case 'remoteok':
      return scrapeRemoteOk();
    case 'arbeitnow':
      return scrapeArbeitnow();
    case 'himalayas':
      return scrapeHimalayas();
    case 'jobicy':
      return scrapeJobicy();
    case 'fourdayweek':
      return scrapeFourDayWeek();
    case 'jooble':
      return scrapeJooble();
    case 'weworkremotely':
      return scrapeWeWorkRemotely();
    case 'workingnomads':
      return scrapeWorkingNomads();
    case 'hasjob':
      return scrapeHasjob();
    case 'workablejobs':
      return scrapeWorkableJobs();
    case 'indeed_email':
    case 'linkedin_email':
    case 'wttj_email':
    case 'opentrain_email':
    case 'iimjobs_email':
    case 'shine_email':
    case 'naukri_email':
    case 'wellfound_email':
    case 'instahyre_email':
    case 'trueup_email':
    case 'startupmap_email':
      return scrapeAlertEmails(provider);
    case 'jsearch':
      return scrapeJSearch();
    case 'googlejobs':
      return scrapeGoogleJobs();
    default:
      throw new Error('Unknown board: ' + provider);
  }
}

// ---------- We Work Remotely (RSS) ----------
const WWR_FEEDS = ['remote-programming-jobs', 'remote-devops-sysadmin-jobs'];

/** One RSS <item> → the fields RADAR keeps. Titles read "Company: Role". Pure, for tests. */
export function parseWwrItem(block: string) {
  const [employer, ...role] = xmlTag(block, 'title').split(': ');
  const link = xmlTag(block, 'link');
  return {
    external_id: xmlTag(block, 'guid') || link,
    employer: employer.trim(),
    title: role.join(': ').trim() || employer.trim(),
    region: xmlTag(block, 'region'),
    description: htmlToText(xmlTag(block, 'description')),
    link,
    posted: xmlTag(block, 'pubDate'),
  };
}

async function scrapeWeWorkRemotely(): Promise<ScrapedJob[]> {
  const jobs = new Map<string, ScrapedJob>();
  for (const feed of WWR_FEEDS) {
    const xml = await fetchText(`https://weworkremotely.com/categories/${feed}.rss`);
    for (const block of xml.match(/<item>[\s\S]*?<\/item>/g) || []) {
      const item = parseWwrItem(block);
      if (!item.link || !isRelevantTitle(item.title)) continue;
      jobs.set(
        item.external_id,
        finalizeJob({
          external_id: item.external_id,
          title: item.title,
          description: item.description + '\n\nSource: We Work Remotely',
          location: 'Remote' + (item.region ? ' (' + item.region + ')' : ''),
          apply_url: item.link,
          department: null,
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          // RSS dates read "Wed, 30 Sep 2026 10:00:00 +0000"; Date.parse understands them, toIso's cleanup would not.
          posted_at: toIso(Date.parse(item.posted) || null),
          employer: item.employer,
        }),
      );
    }
  }
  return [...jobs.values()];
}

// ---------- Working Nomads ----------
async function scrapeWorkingNomads(): Promise<ScrapedJob[]> {
  const data = await fetchJson<any[]>('https://www.workingnomads.com/api/exposed_jobs/');
  return (data || [])
    .filter((job: any) => job.url && job.title && isRelevantTitle(job.title))
    .map((job: any) =>
      finalizeJob({
        external_id: String(job.url.match(/\/(\d+)\/?$/)?.[1] || job.url),
        title: decodeEntities(job.title),
        description:
          htmlToText(job.description || '') + (job.tags ? '\n\nTags: ' + job.tags : '') + '\nSource: Working Nomads',
        location: job.location ? 'Remote (' + job.location + ')' : 'Remote',
        apply_url: job.url,
        department: job.category_name || null,
        salary_min: null,
        salary_max: null,
        salary_currency: null,
        posted_at: toIso(job.pub_date),
        employer: job.company_name || null,
      }),
    );
}

// ---------- Jobs by Workable (the public board of every employer that hires through Workable) ----------
const WORKABLE_BOARD = 'https://jobs.workable.com/api/v1/jobs';

/** Countries read on Jobs by Workable (RADAR_WORKABLE_LOCATIONS, pipe-separated). */
export const workableLocations = () =>
  splitEnvList(process.env.RADAR_WORKABLE_LOCATIONS || 'India|United Arab Emirates', '|');

/**
 * The board's listings → jobs. An employer posts one role once per city (JoVE's "AI Engineer": Bengaluru, Delhi and
 * India, three listings within a second; 168 roles of 2,053 listings on 2026-12-23): those are one job that names
 * every place. It is kept under its first listing, so it stays the same job when a city is added later. Once that
 * listing is older than the read goes back, the role comes under a later one: keepStoredIds in scrape.ts gives it the
 * id it is stored with. Pure, for tests.
 */
export function workableJobs(listings: any[]): ScrapedJob[] {
  const roles = new Map<string, { kept: any; places: Set<string> }>();
  for (const job of listings) {
    if (!job?.id || !job.url || !job.title || job.state !== 'published' || !isRelevantTitle(job.title)) continue;
    const key = [job.company?.id, job.title, job.workplace, job.description].join('\u0001');
    const role = roles.get(key) ?? { kept: job, places: new Set<string>() };
    const [at, was] = [String(job.created), String(role.kept.created)];
    if (at < was || (at === was && String(job.id) < String(role.kept.id))) role.kept = job;
    for (const place of job.locations || []) if (place && place !== 'TELECOMMUTE') role.places.add(String(place));
    roles.set(key, role);
  }
  const part = (heading: string, html: unknown) => {
    const text = htmlToText(typeof html === 'string' ? html : '');
    return text ? heading + '\n' + text : '';
  };
  return [...roles.values()].map(({ kept: job, places }) => {
    // Sorted: the board's order changes between reads, and a job whose location text changes is embedded again.
    // Every place is named (six at most on 2026-12-23): the city match reads this text, and a place left out of it
    // made the job one outside your city.
    const place = [...places].sort().join(' · ');
    const remote = job.workplace === 'remote';
    return finalizeJob({
      external_id: String(job.id),
      title: String(job.title),
      // The requirements hold the years asked for, so they are part of the text RADAR reads and scores.
      description: [
        htmlToText(typeof job.description === 'string' ? job.description : ''),
        part('Requirements', job.requirementsSection),
        part('Benefits', job.benefitsSection),
      ]
        .filter(Boolean)
        .join('\n\n'),
      location: remote ? 'Remote' + (place ? ' (' + place + ')' : '') : place,
      apply_url: String(job.url),
      department: typeof job.department === 'string' && job.department ? job.department : null,
      work_type: remote
        ? 'remote'
        : job.workplace === 'hybrid'
          ? 'hybrid'
          : job.workplace === 'on_site'
            ? 'in-office'
            : null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(job.created),
      employer: job.company?.title || null,
    });
  });
}

async function scrapeWorkableJobs(): Promise<ScrapedJob[]> {
  const listings = new Map<string, any>();
  // A board has 170 s a run (BOARD_TIMEOUT_MS in scrape.ts). A read that fails or does not fit gives nothing: the
  // board lists in no order RADAR can rely on, so half a read can hold half of a role's cities, and that role would
  // be another job at the next read.
  const until = Date.now() + 140_000;
  let failed = false;
  // The countries are read side by side, each one page after page: India and the UAE are about a hundred pages.
  await Promise.all(
    workableLocations().map(async (location) => {
      try {
        let pageToken = '';
        do {
          if (Date.now() > until)
            throw new Error(`Jobs by Workable: ${location} did not fit in one read (RADAR_WORKABLE_LOCATIONS)`);
          // day_range 30 is the board's own "Last month" filter, and it gives 20 listings a page at most.
          const data: any = await fetchJson<any>(
            WORKABLE_BOARD +
              '?' +
              new URLSearchParams({ location, day_range: '30', ...(pageToken ? { pageToken } : {}) }),
          );
          for (const job of data.jobs || []) listings.set(String(job.id), job);
          pageToken = data.jobs?.length ? data.nextPageToken || '' : '';
          if (pageToken) await new Promise((r) => setTimeout(r, 250));
        } while (pageToken && !failed);
      } catch (e) {
        failed = true;
        throw e;
      }
    }),
  );
  return workableJobs([...listings.values()]);
}

// ---------- Hacker News: Who is hiring? ----------
const ROLE_WORDS =
  /engineer|developer|scientist|designer|manager|lead|architect|analyst|sre|devops|founding|intern|researcher|programmer|swe|full[- ]?stack|frontend|backend|ml|ai/i;
/** The word that names the job itself ("engineering" and "team" do not). */
const ROLE_NOUN = /\b(engineer|developer|scientist|programmer|architect|analyst|sre|devops|researcher|swe|mle)s?\b/gi;

/**
 * Posts conventionally start "Company | Role | Location | Remote | Salary | url".
 * We read the first line, pick the segment that looks like a role, and keep the full text as the description.
 */
export function parseHnPost(
  html: string,
): { employer: string; title: string; location: string; salary: string | null; url: string | null } | null {
  const firstLine = decodeEntities(html.split(/<p>/i)[0].replace(/<[^<>]+>/g, '')).replace(/\s+/g, ' ');
  const parts = firstLine
    .split(/ [|•·–—] | \| ?|\|/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  // "*Thinkwell Is Hiring: AI Engineers, …" names the company before "is hiring" or the colon.
  const employer = parts[0]
    .replace(/\(.{0,200}?\)|\*/g, '')
    .split(/ is hiring\b|:/i)[0]
    .trim()
    .slice(0, 80);
  const rest = parts.slice(1);
  const title = rest.find((p) => ROLE_WORDS.test(p) && p.length < 140) || rest[0];
  const salary = rest.find((p) => /[$€£₹]\s?\d|\d+\s?k\b/i.test(p)) || null;
  const location =
    rest.find(
      (p) =>
        p !== title &&
        p !== salary &&
        !p.match(ROLE_NOUN) &&
        /remote|onsite|on-site|hybrid|Remote|REMOTE|Hybrid|HYBRID|Onsite|ONSITE|[A-Z][a-z]+,|\b(US|USA|UK|EU|India|Europe|NYC|SF)\b/.test(
          p,
        ),
    ) || '';
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => decodeEntities(m[1]));
  const url = hrefs.find((h) => /jobs|careers|apply|greenhouse|lever|ashby|workable/i.test(h)) || hrefs[0] || null;

  if (!employer || !title) return null;
  return { employer, title: title.slice(0, 200), location, salary, url };
}

/** Words of a sentence or a requirement ("5+ years as a backend engineer"), never of a job title. */
const NOT_A_TITLE =
  /\b(you|your|we|we're|our|us|years?|experience|looking|hiring|join|who|will|are|is|have|has|with|as an?|help)\b|[.?!]$/i;

/**
 * The job titles one line of a post names: "- Senior Backend Developer ($149k): https://…", "*1. AI Engineer:* Python",
 * "Roles: Data Scientist, ML Engineer", "Senior Applied Scientist (NLP) | Montreal | Hybrid". Pure.
 */
export function rolesInLine(line: string): string[] {
  let text = line
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)|\*/g, ' ')
    .replace(/^[\s\-–—•·+>#]+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .trim();
  const colon = text.indexOf(':');
  if (colon > 0) text = text.slice(0, colon).match(ROLE_NOUN) ? text.slice(0, colon) : text.slice(colon + 1);
  const out: string[] = [];
  for (const part of text.split(/\s+[–—-]\s+|\s*[|;]\s*/)) {
    // "Backend Engineer, ML Engineer" is two jobs; "Software Engineer, MLOps" is one.
    const pieces = (part.match(ROLE_NOUN)?.length ?? 0) > 1 ? part.split(/,|\s+(?:and|&|\+)\s+/) : [part];
    for (const piece of pieces) {
      const title = piece.replace(/\s+/g, ' ').replace(/^[\s,:–—-]+|[\s,:–—-]+$/g, '');
      if (title.length < 3 || title.length > 70 || title.split(' ').length > 8) continue;
      // A title is capitalised ("Senior Engineer", "iOS Engineer"); "engineer" alone is a word from a sentence.
      if (!/[A-Z]/.test(title.split(' ')[0])) continue;
      if (!title.match(ROLE_NOUN) || NOT_A_TITLE.test(title) || !isRelevantTitle(title)) continue;
      out.push(title);
    }
  }
  return out;
}

/**
 * Every role a post names, each with the link on its own line when it has one (often its ATS posting). A post that
 * names its roles only in a sentence ("4 Senior SWEs") gets the first role phrase in it. Pure.
 */
export function hnRoles(html: string, firstLineTitle = ''): { title: string; url: string | null }[] {
  const roles: { title: string; url: string | null }[] = [];
  html.split(/<p>|<br\s*\/?>|\n/i).forEach((raw, n) => {
    const text = decodeEntities(raw.replace(/<[^<>]+>/g, ' '));
    // The first line opens with the employer ("Acme | Senior Engineer | Remote") and links its website.
    const href = n ? [...raw.matchAll(/href="([^"]+)"/g)].map((m) => decodeEntities(m[1]))[0] : undefined;
    for (const title of rolesInLine(n ? text : text.split('|').slice(1).join('|'))) {
      if (roles.length < 8 && !roles.some((r) => r.title.toLowerCase() === title.toLowerCase()))
        roles.push({ title, url: href || null });
    }
  });
  if (roles.length) return roles;
  const phrase = decodeEntities(html.replace(/<[^<>]+>/g, ' ')).match(
    /((?:[A-Z][\w+#/.-]{0,40}\s+){0,3})(Engineer|Developer|Scientist|Programmer|SWE|MLE)s?\b/,
  );
  const title = phrase ? (phrase[1] + phrase[2]).trim() : firstLineTitle;
  return title && isRelevantTitle(title) ? [{ title, url: null }] : [];
}

async function scrapeHackerNews(): Promise<ScrapedJob[]> {
  const search = await fetchJson<any>(
    'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=10',
  );
  // This month's thread and last month's: early in a month the new one has few posts, and a post from four weeks ago
  // is often still open. Newest first, so a company that posted in both keeps its newest post.
  const threads = (search.hits || []).filter((h: any) => /who is hiring/i.test(h.title || '')).slice(0, 2);
  const jobs = new Map<string, ScrapedJob>();
  for (const thread of threads) {
    const item = await fetchJson<any>('https://hn.algolia.com/api/v1/items/' + thread.objectID, { timeoutMs: 40000 });
    for (const c of item.children || []) {
      if (!c.text || c.author === 'whoishiring') continue;
      const post = parseHnPost(c.text);
      if (!post) continue;
      const pay = parseSalaryRange(post.salary);
      const hnLink = 'https://news.ycombinator.com/item?id=' + c.id;
      // One job per role the post names (it used to be one per post, titled from its first line, and a post whose
      // first line named no role was dropped: 56 of December 2026's 177).
      hnRoles(c.text, post.title).forEach((role, i) => {
        const key = jobKey(post.employer, role.title);
        if (jobs.has(key)) return;
        jobs.set(
          key,
          finalizeJob({
            external_id: i ? `${c.id}-${i}` : String(c.id),
            title: role.title,
            description: htmlToText(c.text) + '\n\nHN post: ' + hnLink,
            location: post.location,
            apply_url: role.url || post.url || hnLink,
            department: null,
            salary_min: pay.min,
            salary_max: pay.max,
            salary_currency: pay.currency,
            salary_period: pay.period,
            posted_at: toIso(c.created_at_i),
            employer: post.employer,
          }),
        );
      });
    }
  }
  return [...jobs.values()];
}

// ---------- Remotive ----------
async function scrapeRemotive(): Promise<ScrapedJob[]> {
  const categories = (process.env.RADAR_REMOTIVE_CATEGORIES || 'software-dev,data').split(',');
  const jobs: ScrapedJob[] = [];
  for (const category of categories) {
    const data = await fetchJson<any>(
      'https://remotive.com/api/remote-jobs?category=' + encodeURIComponent(category.trim()),
    );
    for (const job of data.jobs || []) {
      const pay = parseSalaryRange(job.salary);
      jobs.push(
        finalizeJob({
          external_id: String(job.id),
          title: job.title || '',
          description: htmlToText(job.description) + '\n\nSource: Remotive',
          location: 'Remote' + (job.candidate_required_location ? ' (' + job.candidate_required_location + ')' : ''),
          apply_url: job.url || '',
          department: job.category || null,
          work_type: 'remote',
          salary_min: pay.min,
          salary_max: pay.max,
          salary_currency: pay.currency,
          salary_period: pay.period,
          posted_at: toIso(job.publication_date),
          employer: job.company_name || null,
          skills: undefined,
        }),
      );
    }
  }
  return jobs;
}

// ---------- Remote OK ----------
async function scrapeRemoteOk(): Promise<ScrapedJob[]> {
  const data = await fetchJson<any[]>('https://remoteok.com/api');
  return (data || [])
    .filter((job: any) => job.id && job.position)
    .map((job: any) =>
      finalizeJob({
        external_id: String(job.id),
        title: decodeEntities(job.position),
        description: htmlToText(job.description) + '\n\nTags: ' + (job.tags || []).join(', ') + '\nSource: Remote OK',
        location: job.location ? 'Remote (' + job.location + ')' : 'Remote',
        apply_url: job.url || job.apply_url || '',
        department: null,
        work_type: 'remote',
        salary_min: job.salary_min || null,
        salary_max: job.salary_max || null,
        salary_currency: job.salary_min ? 'USD' : null,
        posted_at: toIso(job.date || job.epoch),
        employer: job.company || null,
      }),
    );
}

// ---------- Arbeitnow ----------
async function scrapeArbeitnow(): Promise<ScrapedJob[]> {
  const jobs: ScrapedJob[] = [];
  for (let page = 1; page <= 3; page++) {
    const data = await fetchJson<any>('https://www.arbeitnow.com/api/job-board-api?page=' + page);
    for (const job of data.data || []) {
      jobs.push(
        finalizeJob({
          external_id: job.slug,
          title: job.title || '',
          description: htmlToText(job.description),
          location: job.remote ? (job.location ? job.location + ' (Remote)' : 'Remote') : job.location || '',
          apply_url: job.url || '',
          department: null,
          work_type: job.remote ? 'remote' : null,
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          posted_at: toIso(job.created_at),
          employer: job.company_name || null,
        }),
      );
    }
    if (!data.links?.next) break;
  }
  return jobs;
}

// ---------- Himalayas ----------
async function scrapeHimalayas(): Promise<ScrapedJob[]> {
  const jobs: ScrapedJob[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const url: string =
      'https://himalayas.app/jobs/api?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const data: any = await fetchJson<any>(url);
    for (const job of data.jobs || []) {
      const restrictions: string[] = job.locationRestrictions || [];
      jobs.push(
        finalizeJob({
          external_id: job.guid || job.applicationLink,
          title: job.title || '',
          description: htmlToText(job.description || job.excerpt),
          location: 'Remote' + (restrictions.length ? ' (' + restrictions.join(', ') + ')' : ''),
          apply_url: job.applicationLink || job.guid || '',
          department: job.categories?.[0] || null,
          work_type: 'remote',
          salary_min: job.salaryPeriod === 'hourly' ? null : job.minSalary || null,
          salary_max: job.salaryPeriod === 'hourly' ? null : job.maxSalary || null,
          salary_currency: job.currency || null,
          posted_at: toIso(job.pubDate),
          employer: job.companyName || null,
        }),
      );
    }
    cursor = data.nextCursor || null;
    if (!cursor) break;
  }
  return jobs;
}

// ---------- 4 Day Week (free public API: India, and remote anywhere) ----------
async function scrapeFourDayWeek(): Promise<ScrapedJob[]> {
  const jobs = new Map<string, ScrapedJob>();
  for (const where of ['country=India', 'work_arrangement=remote']) {
    for (let page = 1; page <= 3; page++) {
      const data = await fetchJson<any>(
        `https://4dayweek.io/api/v2/jobs?category=engineering,data&posted_after=30&limit=100&page=${page}&${where}`,
      );
      for (const job of data.data || []) {
        const place = (job.locations || [])
          .map((l: any) => [l.city, l.country].filter(Boolean).join(', '))
          .filter(Boolean)
          .join(' · ');
        const remote = job.work_arrangement === 'remote';
        jobs.set(
          String(job.id),
          finalizeJob({
            external_id: String(job.id),
            title: job.title || '',
            description: String(job.description || '').replace(/\*\*|^#+\s*/gm, ''),
            location: remote ? 'Remote' + (place ? ' (' + place + ')' : '') : place,
            apply_url: job.url || '',
            department: job.category || null,
            work_type: remote ? 'remote' : null,
            salary_min: null,
            salary_max: null,
            salary_currency: null,
            posted_at: toIso(job.posted_at),
            employer: job.company?.name || null,
          }),
        );
      }
      if (!data.has_more) break;
    }
  }
  return [...jobs.values()];
}

// ---------- Jobicy (remote, worldwide) ----------
async function scrapeJobicy(): Promise<ScrapedJob[]> {
  const jobs = new Map<string, ScrapedJob>();
  for (const industry of splitEnvList(process.env.RADAR_JOBICY_INDUSTRIES || 'engineering,data-science')) {
    const data = await fetchJson<any>(
      'https://jobicy.com/api/v2/remote-jobs?count=100&industry=' + encodeURIComponent(industry),
    );
    for (const job of data.jobs || []) {
      if (!job.id || !job.url) continue;
      const geo = String(job.jobGeo || '')
        .replace(/\s+/g, ' ')
        .trim();
      jobs.set(
        String(job.id),
        finalizeJob({
          external_id: String(job.id),
          title: decodeEntities(job.jobTitle || ''),
          description: htmlToText(job.jobDescription || job.jobExcerpt) + '\n\nSource: Jobicy',
          location: 'Remote' + (geo && geo !== 'Anywhere' ? ' (' + geo + ')' : ''),
          apply_url: job.url,
          department: job.jobIndustry?.[0] || null,
          work_type: 'remote',
          salary_min: Number(job.annualSalaryMin) || null,
          salary_max: Number(job.annualSalaryMax) || null,
          salary_currency: job.salaryCurrency || null,
          posted_at: toIso(job.pubDate),
          employer: job.companyName || null,
        }),
      );
    }
  }
  return [...jobs.values()];
}

/**
 * Job search APIs' geographical databases use legacy or specific spellings for some Indian cities.
 * For example, "Gurugram" returns 0 jobs while "Gurgaon" returns 2,600+ jobs.
 */
export function searchCity(city: string): string {
  const c = city.trim().toLowerCase();
  if (c === 'gurugram' || c === 'gurgaon') return 'Gurgaon';
  if (c === 'bengaluru' || c === 'banglore' || c === 'bangalore') return 'Bangalore';
  if (c === 'sas nagar') return 'Mohali';
  return city.trim();
}

/** Targeted tech skills for Indian city queries so results score high against modern developer resumes. */
export function citySearchTerms(): string[] {
  return splitEnvList(process.env.RADAR_CITY_SEARCH_TERMS || 'python,react,node,full stack,developer');
}

/**
 * The Indian cities in your preferences (Mohali, Chandigarh, Gurgaon, Bangalore…), for localized searches.
 * Tricity neighbors (Chandigarh/Mohali) are included so local engineering clusters are not missed.
 */
export async function preferenceCities(): Promise<string[]> {
  const { data } = await createServerClient().from('user_profiles').select('location').not('location', 'is', null);
  // Search terms are cities in India: skip places abroad and words that are not a city ("Worldwide", "test").
  const notHere = new Set(
    ['san francisco', 'new york', 'london', 'toronto', 'singapore', 'dubai'].flatMap((c) => cityAliases(c)),
  );
  const seen = new Map<string, string>();
  for (const rawCity of (data || []).flatMap((p) => splitList(p.location as string))) {
    if (/^(remote|worldwide|anywhere|global|india|test)$/i.test(rawCity) || notHere.has(rawCity.toLowerCase()))
      continue;
    const mapped = searchCity(rawCity);
    seen.set(mapped.toLowerCase(), mapped);
    // If Mohali or Chandigarh is present, ensure both are searched in the Tricity job market
    if (/^(mohali|chandigarh|sas nagar)$/i.test(rawCity)) {
      seen.set('mohali', 'Mohali');
      seen.set('chandigarh', 'Chandigarh');
    }
  }
  return [...seen.values()].slice(0, 12);
}

// ---------- Jooble (official API, many countries) ----------
async function scrapeJooble(): Promise<ScrapedJob[]> {
  const key = process.env.JOOBLE_API_KEY?.trim();
  if (!key) {
    console.warn('[SCRAPE] Jooble skipped: set JOOBLE_API_KEY to enable it.');
    return [];
  }
  const envLocs = process.env.RADAR_JOOBLE_LOCATIONS;
  const pref = await preferenceCities().catch(() => []);
  const locations = envLocs
    ? splitEnvList(envLocs, '|')
    : pref.length
      ? ['India', ...pref.slice(0, 4).map((c) => c + ', India')]
      : splitEnvList('India|United Kingdom|Germany|Netherlands|Remote', '|');
  const jobs = new Map<string, ScrapedJob>();
  for (const location of locations) {
    for (const term of searchTerms()) {
      const data = await fetchJson<any>('https://jooble.org/api/' + encodeURIComponent(key), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ keywords: term, location, page: '1' }),
      }).catch((e) => {
        console.warn('[SCRAPE] Jooble search failed for', location, term, ':', e.message);
        return { jobs: [] };
      });
      for (const job of data.jobs || []) {
        if (!job.id || !job.link) continue;
        const pay = parseSalaryRange(job.salary);
        jobs.set(
          String(job.id),
          finalizeJob({
            external_id: String(job.id),
            title: htmlToText(job.title),
            description: htmlToText(job.snippet) + '\n\nSource: Jooble',
            location: job.location || location,
            apply_url: job.link,
            department: null,
            salary_min: pay.min,
            salary_max: pay.max,
            salary_currency: pay.currency,
            salary_period: pay.period,
            posted_at: toIso(job.updated),
            employer: job.company || null,
          }),
        );
      }
    }
  }
  return [...jobs.values()];
}

// ---------- Hasjob (HasGeek official Atom feed, pure Indian tech jobs) ----------
export function parseHasjobEntry(block: string) {
  const tag = (name: string) => {
    const m = block.match(new RegExp('<' + name + '(?:\\s+[^>]*)?>([\\s\\S]*?)</' + name + '>'));
    return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : '';
  };
  const title = tag('title');
  const linkMatch = block.match(/<link[^>]+href="([^"]+)"/);
  const link = linkMatch ? linkMatch[1] : tag('id');
  const location = tag('location') || 'India';
  const content = tag('content');
  const empMatch =
    content.match(/<strong[^>]*><a[^>]*>([^<]+)<\/a><\/strong>/i) || content.match(/<strong[^>]*>([^<]+)<\/strong>/i);
  const employer = empMatch ? decodeEntities(empMatch[1]).trim() : 'Startup';
  const published = tag('published') || tag('updated');

  return {
    external_id: tag('id') || link,
    title,
    employer,
    location,
    description: htmlToText(content) + '\n\nSource: Hasjob',
    link,
    posted_at: toIso(published),
  };
}

async function scrapeHasjob(): Promise<ScrapedJob[]> {
  const xml = await fetchText('https://hasjob.co/feed').catch((e) => {
    console.warn('[SCRAPE] Hasjob feed fetch failed:', e.message);
    return '';
  });
  if (!xml) return [];
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  const jobs: ScrapedJob[] = [];
  for (const block of entries) {
    const item = parseHasjobEntry(block);
    if (!item.link || !isRelevantTitle(item.title)) continue;
    jobs.push(
      finalizeJob({
        external_id: item.external_id,
        title: item.title,
        description: item.description,
        location: item.location,
        apply_url: item.link,
        department: null,
        salary_min: null,
        salary_max: null,
        salary_currency: null,
        posted_at: item.posted_at,
        employer: item.employer,
      }),
    );
  }
  return jobs;
}

// ---------- JSearch (RapidAPI: aggregated Indeed, Glassdoor & LinkedIn) ----------
async function scrapeJSearch(): Promise<ScrapedJob[]> {
  const key = process.env.JSEARCH_API_KEY?.trim() || process.env.RAPIDAPI_KEY?.trim();
  if (!key) {
    console.info('[SCRAPE] JSearch skipped: set JSEARCH_API_KEY (or RAPIDAPI_KEY) to enable it.');
    return [];
  }
  // With the jsearch flag on, each account's own terms run inside the daily budget (src/lib/scraper/jsearch.ts).
  // Off, or before migration 036, the fixed city searches below run as they always have.
  if (await anyoneHas(createServerClient(), 'jsearch')) {
    const run = await runJsearch(createServerClient(), searchWith(key));
    if (run.stopped !== 'not set up') {
      console.info(
        `[SCRAPE] JSearch: ${run.requests} requests for ${run.accounts} accounts, ${run.jobs.length} jobs (${run.stopped})`,
      );
      return run.jobs;
    }
  }
  const cities = await preferenceCities().catch(() => []);
  const targetCities = cities.length ? cities.slice(0, 4) : ['Mohali', 'Chandigarh', 'Gurgaon', 'Bangalore'];
  const terms = citySearchTerms().slice(0, 2);
  const jobs = new Map<string, ScrapedJob>();

  for (const city of targetCities) {
    for (const term of terms) {
      const query = `${term} in ${city}, India`;
      const data = await fetchJson<any>(
        'https://jsearch.p.rapidapi.com/search?' +
          new URLSearchParams({
            query,
            page: '1',
            num_pages: '1',
            date_posted: 'month',
          }),
        {
          headers: {
            'x-rapidapi-key': key,
            'x-rapidapi-host': 'jsearch.p.rapidapi.com',
          },
          timeoutMs: 15_000,
        },
      ).catch((e) => {
        console.warn('[SCRAPE] JSearch search failed for', query, ':', e.message);
        return { data: [] };
      });

      for (const item of data.data || []) {
        if (!item.job_id || !item.job_title || !isRelevantTitle(item.job_title)) continue;
        const loc = [item.job_city, item.job_state, item.job_country].filter(Boolean).join(', ') || city;
        const externalId = `jsearch:${item.job_id}`;
        jobs.set(
          externalId,
          finalizeJob({
            external_id: externalId,
            title: htmlToText(item.job_title),
            description:
              htmlToText(item.job_description || '') + `\n\nSource: JSearch (${item.job_publisher || 'Indeed/Web'})`,
            location: loc,
            apply_url: item.job_apply_link || '',
            department: null,
            salary_min: item.job_min_salary ? Math.round(Number(item.job_min_salary)) : null,
            salary_max: item.job_max_salary ? Math.round(Number(item.job_max_salary)) : null,
            salary_currency: item.job_salary_currency || (item.job_min_salary ? 'INR' : null),
            posted_at: item.job_posted_at_timestamp ? toIso(item.job_posted_at_timestamp) : new Date().toISOString(),
            employer: item.employer_name || null,
          }),
        );
      }
    }
  }

  return [...jobs.values()];
}

// ---------- Google Jobs (via Serper.dev: indexes Indeed India postings) ----------
async function scrapeGoogleJobs(): Promise<ScrapedJob[]> {
  const key = process.env.SERPER_API_KEY?.trim();
  if (!key) {
    console.info('[SCRAPE] Google Jobs skipped: set SERPER_API_KEY to enable it.');
    return [];
  }
  const cities = await preferenceCities().catch(() => []);
  const targetCities = cities.length ? cities.slice(0, 4) : ['Mohali', 'Chandigarh', 'Gurgaon', 'Bangalore'];
  const terms = citySearchTerms().slice(0, 2);
  const jobs = new Map<string, ScrapedJob>();

  for (const city of targetCities) {
    for (const term of terms) {
      const q = `${term} developer jobs in ${city}`;
      const data = await fetchJson<any>('https://google.serper.dev/jobs', {
        method: 'POST',
        headers: {
          'X-API-KEY': key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q,
          gl: 'in',
          hl: 'en',
          location: `${city}, India`,
        }),
        timeoutMs: 15_000,
      }).catch((e) => {
        console.warn('[SCRAPE] Google Jobs search failed for', q, ':', e.message);
        return { jobs: [] };
      });

      for (const item of data.jobs || []) {
        const link = item.link || item.jobProviders?.[0]?.link;
        if (!item.title || !link || !isRelevantTitle(item.title)) continue;
        const externalId = `googlejobs:${createHash('sha1').update(`${item.companyName}:${item.title}:${link}`).digest('hex').slice(0, 16)}`;
        // The first figure in the JD and the words after it: a word elsewhere in it never sets the period.
        const pay = salaryIn(item.description);

        jobs.set(
          externalId,
          finalizeJob({
            external_id: externalId,
            title: htmlToText(item.title),
            description:
              htmlToText(item.description || '') + `\n\nSource: Google Jobs (${item.via || 'Indeed/Direct'})`,
            location: item.location || city,
            apply_url: link,
            department: null,
            salary_min: pay.min,
            salary_max: pay.max,
            salary_currency: pay.currency,
            salary_period: pay.period,
            posted_at: new Date().toISOString(),
            employer: item.companyName || null,
          }),
        );
      }
    }
  }

  return [...jobs.values()];
}
