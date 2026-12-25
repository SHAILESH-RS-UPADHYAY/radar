/* eslint-disable @typescript-eslint/no-explicit-any */

// ============================
// RADAR — Company ATS adapters
// ============================
// One adapter per applicant-tracking system. All of them use the public, unauthenticated
// job-board endpoints the ATS itself serves to the company's careers page.
//
// ats_identifier formats:
//   greenhouse       board token          e.g. "stripe"
//   lever            site slug            e.g. "meesho"   (prefix "eu:" for api.eu.lever.co)
//   ashby            board name           e.g. "linear"
//   workable         account slug         e.g. "blueground"
//   smartrecruiters  company identifier   e.g. "ServiceNow"
//   recruitee        subdomain            e.g. "bunq"
//   personio         subdomain            e.g. "personio"
//   breezy           subdomain            e.g. "acme"
//   teamtailor       career-site host     e.g. "careers.neat.no" or "chip.teamtailor.com"
//   workday          tenant/wdN/site      e.g. "nvidia/wd5/NVIDIAExternalCareerSite"
//   amazon           ISO-3 country code   e.g. "IND"
//   rippling         board slug           e.g. "rippling"
//   bamboohr         subdomain            e.g. "acme"

import {
  decodeEntities,
  fetchJson,
  fetchText,
  finalizeJob,
  htmlToText,
  inferExperience,
  inferWorkType,
  isRelevantTitle,
  mapLimit,
  parseSalaryNumber,
  parseSalaryRange,
  searchTerms,
  toIso,
  xmlTag,
  type ScrapedJob,
} from './utils';
import { scrapeBoard, BOARD_PROVIDERS } from './boards';
import { publicFetch } from '@/lib/net/public';

export type { ScrapedJob } from './utils';

// Big employers list thousands of roles; cap how many we pull (and fetch details for) per company.
const MAX_PER_COMPANY = Number(process.env.RADAR_MAX_JOBS_PER_COMPANY || 150);

// ---------- Greenhouse ----------
export async function scrapeGreenhouse(token: string): Promise<ScrapedJob[]> {
  const data = await fetchJson<any>('https://boards-api.greenhouse.io/v1/boards/' + token + '/jobs?content=true');
  return (data.jobs || []).map((job: any) => {
    const description = htmlToText(job.content);
    return finalizeJob({
      external_id: String(job.id),
      title: job.title || '',
      description,
      // Epic Games fills the parts of a place it leaves open with the word BLANK ("BLANK,BLANK,Multiple Locations").
      location: (job.location?.name || '').replace(/\bBLANK,\s*/g, ''),
      apply_url: job.absolute_url || '',
      department: job.departments?.[0]?.name || null,
      // The list feed never carries pay; greenhousePay() reads it per job when the JD is opened.
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(job.first_published || job.updated_at),
      employer: null,
    });
  });
}

/** One posting's pay range from Greenhouse's per-job API (`pay_transparency`), or null. */
export async function greenhousePay(
  token: string,
  jobId: string,
): Promise<{ min: number; max: number; currency: string | null } | null> {
  const job = await fetchJson<any>(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs/${encodeURIComponent(jobId)}?pay_transparency=true`,
    { retries: 0, timeoutMs: 5_000 },
  ).catch(() => null);
  const pay = job?.pay_input_ranges?.[0];
  return pay
    ? {
        min: Math.round(pay.min_cents / 100),
        max: Math.round(pay.max_cents / 100),
        currency: pay.currency_type || null,
      }
    : null;
}

// ---------- Eightfold ----------
// Career sites on Eightfold expose /api/apply/v2 (their robots.txt allows it even where the rest is disallowed).
// Checked 2026-09-30: Netflix answers; Microsoft, PayPal, Qualcomm and Starbucks refuse bots (403), so they are not used.
// Identifier: "<careers host>|<company domain>", e.g. "explore.jobs.netflix.net|netflix.com".
async function scrapeEightfold(identifier: string): Promise<ScrapedJob[]> {
  const [host, domain] = identifier.split('|');
  if (!host || !domain) throw new Error('Eightfold identifier must be host|domain, got "' + identifier + '"');
  const api = `https://${host}/api/apply/v2/jobs`;
  const listed = new Map<string, any>();
  for (const term of searchTerms()) {
    // Some tenants (BCG) return 10 per page whatever `num` asks, so pages advance by what came back.
    for (let start = 0; start < 200 && listed.size < MAX_PER_COMPANY;) {
      const page = await fetchJson<any>(
        `${api}?domain=${encodeURIComponent(domain)}&start=${start}&num=50&query=${encodeURIComponent(term)}`,
      );
      const batch = page.positions || [];
      for (const p of batch) if (p.id && isRelevantTitle(p.name || '')) listed.set(String(p.id), p);
      start += batch.length;
      if (!batch.length || start >= (page.count ?? 0)) break;
    }
  }
  // The list leaves the description empty; each posting's own endpoint has it.
  const postings = [...listed.values()].slice(0, MAX_PER_COMPANY);
  const detailed = await mapLimit(postings, 3, (p: any) =>
    fetchJson<any>(`${api}/${p.id}?domain=${encodeURIComponent(domain)}`).catch(() => p),
  );
  return detailed.map((p: any) =>
    finalizeJob({
      external_id: String(p.id),
      title: p.name || p.posting_name || '',
      description: htmlToText(p.job_description || ''),
      location: (p.locations || [p.location]).filter(Boolean).join(' / '),
      apply_url: p.canonicalPositionUrl || `https://${host}/careers/job/${p.id}`,
      department: p.department || null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(p.t_create),
      employer: null,
    }),
  );
}

// ---------- Lever ----------
export async function scrapeLever(slug: string): Promise<ScrapedJob[]> {
  const eu = slug.startsWith('eu:');
  const site = eu ? slug.slice(3) : slug;
  const host = eu ? 'https://api.eu.lever.co' : 'https://api.lever.co';
  const data = await fetchJson<any[]>(host + '/v0/postings/' + site + '?mode=json');
  return (data || []).map((job: any) => {
    const lists = (job.lists || []).map((l: any) => l.text + '\n' + htmlToText(l.content)).join('\n\n');
    // The HTML versions keep paragraphs and bullets; the plain ones are the fallback.
    const description = [
      htmlToText(job.description) || job.descriptionPlain,
      lists,
      htmlToText(job.additional) || job.additionalPlain || '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const location = job.categories?.allLocations?.join(' / ') || job.categories?.location || '';
    return finalizeJob({
      external_id: job.id,
      title: job.text || '',
      description,
      location,
      apply_url: job.hostedUrl || job.applyUrl || '',
      department: job.categories?.team || job.categories?.department || null,
      work_type:
        job.workplaceType === 'remote'
          ? 'remote'
          : job.workplaceType === 'hybrid'
            ? 'hybrid'
            : job.workplaceType === 'onsite'
              ? 'in-office'
              : inferWorkType(location),
      // Lever says the interval: per-year-salary, per-month-salary, per-hour-wage. A month's pay is stored ×12.
      ...leverPay(job.salaryRange),
      posted_at: toIso(job.createdAt),
      employer: null,
    });
  });
}

// ---------- Ashby ----------
export async function scrapeAshby(board: string): Promise<ScrapedJob[]> {
  const data = await fetchJson<any>(
    'https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(board) + '?includeCompensation=true',
  );
  return (data.jobs || [])
    .filter((job: any) => job.isListed !== false)
    .map((job: any) => {
      const pay = parseSalaryRange(
        job.compensation?.compensationTierSummary || job.compensation?.scrapeableCompensationSalarySummary,
      );
      const location = [job.location, ...(job.secondaryLocations || []).map((l: any) => l.location)]
        .filter(Boolean)
        .join(' / ');
      return finalizeJob({
        external_id: job.id,
        title: job.title || '',
        description: htmlToText(job.descriptionHtml) || job.descriptionPlain || '',
        location,
        apply_url: job.jobUrl || job.applyUrl || '',
        department: job.department || job.team || null,
        work_type:
          job.workplaceType === 'Remote' || job.isRemote
            ? 'remote'
            : job.workplaceType === 'Hybrid'
              ? 'hybrid'
              : job.workplaceType === 'OnSite'
                ? 'in-office'
                : null,
        salary_min: pay.min,
        salary_max: pay.max,
        salary_currency: pay.currency,
        salary_period: pay.period,
        posted_at: toIso(job.publishedAt),
        employer: null,
      });
    });
}

// ---------- Workable ----------
async function scrapeWorkable(account: string): Promise<ScrapedJob[]> {
  const data = await fetchJson<any>('https://apply.workable.com/api/v1/widget/accounts/' + account + '?details=true');
  return (data.jobs || []).map((job: any) => {
    const location = [job.city, job.state, job.country].filter(Boolean).join(', ');
    return finalizeJob({
      external_id: job.shortcode || job.code,
      title: job.title || '',
      description: htmlToText(job.description),
      location: job.telecommuting ? (location ? location + ' (Remote)' : 'Remote') : location,
      apply_url: job.url || job.application_url || '',
      department: job.department || job.function || null,
      work_type: job.telecommuting ? 'remote' : null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(job.published_on || job.created_at),
      employer: null,
    });
  });
}

// ---------- SmartRecruiters ----------
// The list endpoint has no description, so we fetch details for relevant postings only.
// "DeliveryHero?country=ae" reads one country of a board (the API's own filter): talabat's 53 postings in Dubai
// in place of the first 150 of Delivery Hero's 793.
async function scrapeSmartRecruiters(board: string): Promise<ScrapedJob[]> {
  const [company, filter] = board.split('?');
  const base = 'https://api.smartrecruiters.com/v1/companies/' + company + '/postings';
  const listings: any[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await fetchJson<any>(base + '?limit=100&offset=' + offset + (filter ? '&' + filter : ''));
    listings.push(...(page.content || []));
    if (listings.length >= (page.totalFound || 0) || !page.content?.length) break;
  }
  const relevant = listings.filter((p) => isRelevantTitle(p.name || '')).slice(0, MAX_PER_COMPANY);

  const jobs = await mapLimit(relevant, 6, async (p) => {
    let description = '';
    let url = 'https://jobs.smartrecruiters.com/' + company + '/' + p.id;
    try {
      const detail = await fetchJson<any>(base + '/' + p.id, { retries: 1 });
      const s = detail.jobAd?.sections || {};
      description = [s.jobDescription?.text, s.qualifications?.text, s.additionalInformation?.text]
        .map(htmlToText)
        .filter(Boolean)
        .join('\n\n');
      url = detail.postingUrl || url;
    } catch {
      // keep the listing even when its detail page fails
    }
    const loc = p.location || {};
    return finalizeJob({
      external_id: String(p.id),
      title: (p.name || '').trim(),
      description,
      location: loc.fullLocation || [loc.city, loc.region, loc.country?.toUpperCase()].filter(Boolean).join(', '),
      apply_url: url,
      department: p.department?.label || p.function?.label || null,
      work_type: loc.remote ? 'remote' : loc.hybrid ? 'hybrid' : null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(p.releasedDate),
      employer: null,
    });
  });
  return jobs;
}

// ---------- Recruitee ----------
async function scrapeRecruitee(subdomain: string): Promise<ScrapedJob[]> {
  const data = await fetchJson<any>('https://' + subdomain + '.recruitee.com/api/offers/');
  return (data.offers || []).map((job: any) =>
    finalizeJob({
      external_id: String(job.id),
      title: job.title || '',
      description: [htmlToText(job.description), htmlToText(job.requirements)].filter(Boolean).join('\n\n'),
      location: job.location || [job.city, job.country].filter(Boolean).join(', '),
      apply_url: job.careers_url || job.careers_apply_url || '',
      department: job.department || null,
      work_type: job.remote ? 'remote' : job.hybrid ? 'hybrid' : job.on_site ? 'in-office' : null,
      salary_min: parseSalaryNumber(job.salary?.min),
      salary_max: parseSalaryNumber(job.salary?.max),
      salary_currency: job.salary?.currency || null,
      posted_at: toIso(job.published_at || job.created_at),
      employer: null,
    }),
  );
}

// ---------- Personio (XML feed) ----------
export async function scrapePersonio(subdomain: string): Promise<ScrapedJob[]> {
  // A company's page is on personio.de or on personio.com, with the same feed (checked 2026-12-24). Discovery stores
  // the subdomain for both, so .com is tried when .de does not answer.
  let host = subdomain + '.jobs.personio.de';
  const xml = await fetchText('https://' + host + '/xml?language=en').catch(() =>
    fetchText('https://' + (host = subdomain + '.jobs.personio.com') + '/xml?language=en'),
  );
  const tag = xmlTag;
  const positions = xml.match(/<position>[\s\S]*?<\/position>/g) || [];
  return positions.map((block) => {
    const id = tag(block, 'id');
    const sections = (block.match(/<jobDescription>[\s\S]*?<\/jobDescription>/g) || [])
      .map((d) => tag(d, 'name') + '\n' + htmlToText(tag(d, 'value')))
      .join('\n\n');
    const years = tag(block, 'yearsOfExperience');
    return finalizeJob({
      external_id: id,
      title: tag(block, 'name'),
      description: sections + (years ? '\n\nExperience: ' + years + ' years' : ''),
      location: tag(block, 'office'),
      apply_url: 'https://' + host + '/job/' + id,
      department: tag(block, 'department') || null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(tag(block, 'createdAt')),
      employer: null,
    });
  });
}

// ---------- Rippling ----------
// The list has no descriptions; each job's detail does (company, role and pay sections as HTML).
export async function scrapeRippling(slug: string): Promise<ScrapedJob[]> {
  const base = 'https://api.rippling.com/platform/api/ats/v1/board/' + encodeURIComponent(slug) + '/jobs';
  const list = (await fetchJson<any[]>(base)).filter((j) => isRelevantTitle(String(j.name || '').trim()));
  return mapLimit(list.slice(0, MAX_PER_COMPANY), 4, async (job: any) => {
    const detail = await fetchJson<any>(base + '/' + job.uuid).catch(() => null);
    const d = detail?.description || {};
    return finalizeJob({
      external_id: job.uuid,
      title: String(job.name || '').trim(),
      description: [d.company, d.role]
        .filter(Boolean)
        .map((h: string) => htmlToText(h))
        .join('\n\n'),
      location: job.workLocation?.label || '',
      apply_url: job.url || '',
      department: job.department?.label || null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(detail?.createdOn),
      employer: null,
    });
  });
}

// ---------- BambooHR ----------
export async function scrapeBambooHR(subdomain: string): Promise<ScrapedJob[]> {
  const site = 'https://' + subdomain + '.bamboohr.com/careers';
  const data = await fetchJson<any>(site + '/list');
  const list = (data.result || []).filter((j: any) => isRelevantTitle(j.jobOpeningName || ''));
  return mapLimit(list.slice(0, MAX_PER_COMPANY), 4, async (job: any) => {
    const detail = await fetchJson<any>(site + '/' + job.id + '/detail').catch(() => null);
    const o = detail?.result?.jobOpening || {};
    const where = [job.location?.city, job.location?.state, job.location?.country].filter(Boolean).join(', ');
    return finalizeJob({
      external_id: String(job.id),
      title: job.jobOpeningName || '',
      description: htmlToText(o.description || ''),
      location: where || (job.isRemote ? 'Remote' : ''),
      apply_url: site + '/' + job.id,
      department: job.departmentLabel || null,
      work_type: job.isRemote ? 'remote' : null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(o.datePosted),
      employer: null,
    });
  });
}

/**
 * The stored range of a job whose board gives the years in a field of its own ("4 to 6", "7 -12 Years"), read with the
 * JD. The JD stays as the board wrote it: a changed one counts as a re-post, which opens a job RADAR had seen closed.
 */
const yearsFrom = (field: unknown, title: string, jd: string) => {
  const years = String(field ?? '').trim();
  return inferExperience(title, `Experience: ${years}${/\b(?:years?|yrs?)\b/i.test(years) ? '' : ' years'}\n\n${jd}`);
};

// ---------- Keka (identifier "sub" or "sub/portal") ----------
// robots.txt allows /careers only; the list carries the whole description, so one request a board.
export async function scrapeKeka(identifier: string): Promise<ScrapedJob[]> {
  const [sub, portal = 'default'] = identifier.split('/');
  const site = `https://${sub}.keka.com/careers`;
  const list = await fetchJson<any[]>(`${site}/api/jobs/${portal}/active`);
  return (list || [])
    .filter((j) => j?.id && isRelevantTitle(j.title || ''))
    .slice(0, MAX_PER_COMPANY)
    .map((j) => {
      const description = htmlToText(j.description || j.excerpt || '');
      return finalizeJob({
        external_id: String(j.id),
        title: j.title,
        description,
        experience_required: yearsFrom(j.experience, j.title, description),
        location: (j.jobLocations || []).map((l: any) => [l.city, l.countryName].filter(Boolean).join(', ')).join('; '),
        apply_url: `${site}/${portal === 'default' ? '' : portal + '/'}jobdetails/${j.id}`,
        department: j.departmentName || null,
        salary_min: null,
        salary_max: null,
        salary_currency: null,
        posted_at: toIso(j.publishedOn),
        employer: null,
      });
    });
}

// ---------- Darwinbox (identifier: the full host, e.g. acme.darwinbox.in) ----------
// Its careers app reads a public JSON API; the site has no robots.txt.
export async function scrapeDarwinbox(host: string): Promise<ScrapedJob[]> {
  const api = `https://${host}/ms/candidateapi/job/alljobs`;
  const all: any[] = [];
  for (let page = 1; page <= 20; page++) {
    const data = await fetchJson<any>(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page, limit: 50 }),
    });
    all.push(...(data?.data || []));
    if (!data?.data?.length || all.length >= Number(data.job_counts || 0)) break;
  }
  return all
    .filter((j) => j?.id && isRelevantTitle(j.title || ''))
    .slice(0, MAX_PER_COMPANY)
    .map((j) => {
      const description = htmlToText(decodeEntities(j.jd_summary || ''));
      return finalizeJob({
        external_id: String(j.id),
        title: j.title,
        description,
        experience_required: yearsFrom(j.experience, j.title, description),
        location: (j.officelocations_area || [j.locations])
          .filter(Boolean)
          .map((l: string) => l.replace(/\s+/g, ' ').trim())
          .join('; '),
        apply_url: `https://${host}/ms/candidatev2/main/careers/jobDetails/${j.id}`,
        department: j.department_name || null,
        work_type: Number(j.is_remote) ? 'remote' : null,
        salary_min: null,
        salary_max: null,
        salary_currency: null,
        posted_at: j.posted_on ? new Date(Number(j.posted_on) * 1000).toISOString() : toIso(j.created_on),
        employer: null,
      });
    });
}

// ---------- Breezy HR ----------
async function scrapeBreezy(subdomain: string): Promise<ScrapedJob[]> {
  const data = await fetchJson<any[]>('https://' + subdomain + '.breezy.hr/json');
  return (data || []).map((job: any) => {
    const pay = parseSalaryRange(job.salary);
    return finalizeJob({
      external_id: job.id,
      title: job.name || '',
      // The public feed has no description; the title + department still embed usefully.
      description: [job.name, job.department, job.type?.name].filter(Boolean).join(' · '),
      location: job.location?.name || '',
      apply_url: job.url || '',
      department: job.department || null,
      work_type: job.location?.is_remote ? 'remote' : null,
      salary_min: pay.min,
      salary_max: pay.max,
      salary_currency: pay.currency,
      salary_period: pay.period,
      posted_at: toIso(job.published_date),
      employer: null,
    });
  });
}

// ---------- Teamtailor ----------
// Every Teamtailor career site (custom domain or *.teamtailor.com) serves a public JSON Feed at /jobs.json,
// with a schema.org JobPosting per item.
export async function scrapeTeamtailor(host: string): Promise<ScrapedJob[]> {
  const feed = await fetchJson<any>('https://' + host + '/jobs.json', { via: publicFetch });
  return (feed.items || []).map((item: any) => {
    const posting = item._jobposting || {};
    const places = (posting.jobLocation || [])
      .map((p: any) => String(p.address?.addressLocality || '').trim())
      .filter(Boolean);
    return finalizeJob({
      external_id: String(posting.identifier?.value ?? item.id ?? ''),
      title: item.title || '',
      description: htmlToText(item.content_html),
      location: [...new Set(places)].join(' / '),
      apply_url: item.url || '',
      department: null,
      work_type: posting.jobLocationType === 'TELECOMMUTE' ? 'remote' : null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(item.date_published || posting.datePosted),
      employer: null,
    });
  });
}

// ---------- Workday ----------
// Uses the JSON endpoints behind every *.myworkdayjobs.com careers site. Large tenants have
// thousands of roles, so we search with RADAR_SEARCH_TERMS and cap the result.
async function scrapeWorkday(identifier: string): Promise<ScrapedJob[]> {
  const [tenant, wd, site] = identifier.split('/');
  if (!tenant || !wd || !site) throw new Error('Workday identifier must be tenant/wdN/site, got "' + identifier + '"');
  const host = 'https://' + tenant + '.' + wd + '.myworkdayjobs.com';
  const api = host + '/wday/cxs/' + tenant + '/' + site;

  const postings = new Map<string, any>();
  for (const term of searchTerms()) {
    for (let offset = 0; offset < 200 && postings.size < MAX_PER_COMPANY; offset += 20) {
      const page = await fetchJson<any>(api + '/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: term }),
      });
      const batch = page.jobPostings || [];
      for (const p of batch) if (p.externalPath && isRelevantTitle(p.title || '')) postings.set(p.externalPath, p);
      if (batch.length < 20) break;
    }
  }

  const list = [...postings.values()].slice(0, MAX_PER_COMPANY);
  return mapLimit(list, 5, async (p) => {
    let info: any = {};
    try {
      info = (await fetchJson<any>(api + p.externalPath, { retries: 1 })).jobPostingInfo || {};
    } catch {
      // fall back to the listing fields
    }
    const location =
      [info.location, ...(info.additionalLocations || [])].filter(Boolean).join(' / ') || p.locationsText || '';
    return finalizeJob({
      external_id: info.jobReqId || p.bulletFields?.[0] || p.externalPath,
      title: info.title || p.title || '',
      description: htmlToText(info.jobDescription),
      location,
      apply_url: info.externalUrl || host + '/' + site + p.externalPath,
      department: null,
      work_type: inferWorkType(location + ' ' + (info.remoteType || '')),
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(info.startDate),
      employer: null,
    });
  });
}

// ---------- Amazon (amazon.jobs search API) ----------
async function scrapeAmazon(countryCode: string): Promise<ScrapedJob[]> {
  const seen = new Map<string, any>();
  for (const term of searchTerms()) {
    for (let offset = 0; offset < 200 && seen.size < MAX_PER_COMPANY; offset += 100) {
      const url =
        'https://www.amazon.jobs/en/search.json?result_limit=100&sort=recent&offset=' +
        offset +
        '&base_query=' +
        encodeURIComponent(term) +
        '&normalized_country_code%5B%5D=' +
        encodeURIComponent(countryCode || 'IND');
      const data = await fetchJson<any>(url);
      const batch = data.jobs || [];
      for (const j of batch) if (isRelevantTitle(j.title || '')) seen.set(j.id_icims || j.id, j);
      if (batch.length < 100) break;
    }
  }
  return [...seen.values()].slice(0, MAX_PER_COMPANY).map((job: any) =>
    finalizeJob({
      external_id: String(job.id_icims || job.id),
      title: job.title || '',
      description: [
        htmlToText(job.description),
        'Basic qualifications:\n' + htmlToText(job.basic_qualifications),
        'Preferred qualifications:\n' + htmlToText(job.preferred_qualifications),
      ].join('\n\n'),
      location: job.normalized_location || job.location || '',
      apply_url: 'https://www.amazon.jobs' + (job.job_path || ''),
      department: job.job_category || null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(job.posted_date),
      employer: null,
    }),
  );
}

// ---------- Dispatcher ----------

// ---------- micro1 ----------
// micro1's job board (jobs.micro1.ai) lists every post in its public sitemap; each post page carries a schema.org
// JobPosting in its Next.js payload (robots.txt allows everything). Posts that exclude India are skipped.

/** The JobPosting JSON-LD inside a micro1 post page, or null. Pure, for tests. */
export function micro1Posting(html: string): any | null {
  // The page streams its data as self.__next_f.push([1,"<json string>"]) chunks; the JSON-LD is one of them.
  const flight = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)]
    .map((m) => {
      try {
        return JSON.parse(m[1]) as string;
      } catch {
        return '';
      }
    })
    .join('');
  const at = flight.indexOf('{"@context":"https://schema.org/","@type":"JobPosting"');
  if (at < 0) return null;
  // The object's end: braces balanced outside strings.
  let depth = 0;
  let inString = false;
  for (let i = at; i < flight.length; i++) {
    const ch = flight[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        return JSON.parse(flight.slice(at, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

const MICRO1_MAX_POSTS = 400;

async function scrapeMicro1(): Promise<ScrapedJob[]> {
  const sitemap = await fetchText('https://jobs.micro1.ai/sitemap.xml');
  const ids = [
    ...new Set([...sitemap.matchAll(/jobs\.micro1\.ai\/post\/([0-9a-f-]{36})/gi)].map((m) => m[1].toLowerCase())),
  ];
  // ponytail: every post page is read each cycle (~300 small pages); only read unseen ids if the run gets slow.
  const jobs = await mapLimit(ids.slice(0, MICRO1_MAX_POSTS), 4, async (id) => {
    const url = 'https://jobs.micro1.ai/post/' + id;
    const post = micro1Posting(await fetchText(url, 15_000).catch(() => ''));
    if (!post?.title) return null;
    const countries: string[] = (post.applicantLocationRequirements || []).map((c: any) => String(c?.name || ''));
    if (countries.length && !countries.some((c) => /^india$/i.test(c))) return null;
    const skills: string[] = (post.skills || []).map(String).filter(Boolean);
    return finalizeJob({
      external_id: id,
      title: decodeEntities(String(post.title)),
      description: [htmlToText(post.description || ''), skills.length ? 'Skills: ' + skills.join(', ') : '']
        .filter(Boolean)
        .join('\n\n'),
      location: post.jobLocationType === 'TELECOMMUTE' ? 'Remote' : 'Not specified',
      apply_url: url,
      department: null,
      work_type: post.jobLocationType === 'TELECOMMUTE' ? 'remote' : null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      posted_at: toIso(post.datePosted),
      employer: null,
    });
  });
  return jobs.filter((j): j is ScrapedJob => !!j);
}

export async function scrapeCompany(provider: string | null, identifier: string | null): Promise<ScrapedJob[]> {
  if (!provider) return [];
  let jobs: ScrapedJob[];
  switch (provider) {
    case 'greenhouse':
      jobs = await scrapeGreenhouse(identifier!);
      break;
    case 'lever':
      jobs = await scrapeLever(identifier!);
      break;
    case 'ashby':
      jobs = await scrapeAshby(identifier!);
      break;
    case 'workable':
      jobs = await scrapeWorkable(identifier!);
      break;
    case 'smartrecruiters':
      jobs = await scrapeSmartRecruiters(identifier!);
      break;
    case 'recruitee':
      jobs = await scrapeRecruitee(identifier!);
      break;
    case 'personio':
      jobs = await scrapePersonio(identifier!);
      break;
    case 'breezy':
      jobs = await scrapeBreezy(identifier!);
      break;
    case 'teamtailor':
      jobs = await scrapeTeamtailor(identifier!);
      break;
    case 'workday':
      jobs = await scrapeWorkday(identifier!);
      break;
    case 'amazon':
      jobs = await scrapeAmazon(identifier || 'IND');
      break;
    case 'eightfold':
      jobs = await scrapeEightfold(identifier || '');
      break;
    case 'rippling':
      jobs = await scrapeRippling(identifier!);
      break;
    case 'bamboohr':
      jobs = await scrapeBambooHR(identifier!);
      break;
    case 'keka':
      jobs = await scrapeKeka(identifier!);
      break;
    case 'darwinbox':
      jobs = await scrapeDarwinbox(identifier!);
      break;
    case 'micro1':
      jobs = await scrapeMicro1();
      break;
    default:
      if ((BOARD_PROVIDERS as readonly string[]).includes(provider)) {
        jobs = await scrapeBoard(provider);
        break;
      }
      throw new Error('No adapter for provider: ' + provider);
  }
  return jobs.filter((j) => j.external_id && j.title && j.apply_url && isRelevantTitle(j.title));
}

/** Lever's salaryRange as a year's pay, with the period its interval names. Pure. */
export function leverPay(range: { min?: unknown; max?: unknown; currency?: string; interval?: string } | undefined) {
  const interval = range?.interval || '';
  const period = /hour/i.test(interval)
    ? 'hour'
    : /month/i.test(interval)
      ? 'month'
      : /year|annual/i.test(interval)
        ? 'year'
        : null;
  // A day's, a week's or a one-time figure is no year's pay: left out rather than guessed.
  if (interval && !period) return { salary_min: null, salary_max: null, salary_currency: null, salary_period: null };
  const yearly = (v: unknown) => {
    const n = parseSalaryNumber(v);
    return n !== null && period === 'month' ? n * 12 : n;
  };
  return {
    salary_min: yearly(range?.min),
    salary_max: yearly(range?.max),
    salary_currency: range?.currency || null,
    salary_period: period as 'year' | 'month' | 'hour' | null,
  };
}
