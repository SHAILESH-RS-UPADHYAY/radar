// Have you applied to this role already? One answer for the scan, Discovery, the Vault, ZERO-DAY, HACK, OVERCLOCK
// and Gmail, so a role you applied to (here, on another site, or rejected since) is never sent twice.
import type { SupabaseClient } from '@supabase/supabase-js';
import { companyKey } from '@/lib/scraper/utils';
import { atsFromUrl, formUrlOf } from './form';
import { postingKey, postingKeys } from './lane';

/**
 * An application RADAR knows, at any stage (rejected and withdrawn ones too): sent by RADAR, recorded from a page you
 * applied on, or read from Gmail after you applied on another site.
 */
export interface Applied {
  id?: string;
  /** The job this application was sent to (a scan skips it: it is the application, not a repeat). */
  job_id?: string;
  company: string;
  title: string;
  /** Read from Gmail: the title is what the mail said, often shorter than the posting's ("AI-Native Engineer"). */
  gmail?: boolean;
  stage?: string | null;
  applied_at?: string | null;
  /** The links its posting is reached by (postingKeys), for repeatOf. */
  keys?: string[];
  /** Other names its employer goes by, from the Kit (see otherNames). */
  also?: string[];
}

/** What repeatOf reads of a job, as a read of `jobs` gives it. */
export interface Listing {
  title: string;
  employer: string | null;
  external_id: string;
  apply_url: string;
  resolved_url?: string | null;
  companies: { name: string; ats_provider?: string | null; ats_identifier?: string | null } | null;
}

/** The apply link of a job that stands for an application found in Gmail (there is no posting behind it). */
export const MAIL_JOB_URL = 'https://mail.google.com/';

/** Lowercase words, one space apart: "Tonic.ai" reads as "tonic ai". */
export const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A role without its place or team: "AI-Native Engineer, New Grad (Hybrid)" → "ai native engineer new grad". */
export const roleCore = (title: string) => words(title.split(/\s+[(–—|-]/)[0]);

/** First words too common to stand for a company on their own. */
export const COMMON_FIRST =
  /^(open|data|global|smart|first|next|digital|united|american|blue|green|true|deep|super|cloud|tech|group|health|bank|capital|systems|solutions|software|services|network|media|energy|power|north|south|east|west|prime|alpha|nova|bright|clear|future|modern|human|general|your|team)$/;

/**
 * Words that set a role's level: "Lead Research Engineer" is not "Research Engineer". "New Grad" is a hiring track,
 * not a level: mails drop it ("AI-Native Engineer" for Clara's "AI-Native Engineer, New Grad").
 */
const LEVELS =
  /\b(senior|sr|lead|staff|principal|junior|jr|head|chief|founding|intern|internship|manager|director|associate|i|ii|iii|iv|v|1|2|3|4|5)\b/g;
export const role = (title: string) => {
  const t = words(title);
  return { title: t, core: roleCore(title), level: [...new Set(t.match(LEVELS))].sort().join(' ') };
};
/**
 * The name inside a board's own handle: SmartRecruiters writes "Indegenelimited", "Boschgroup" and
 * "Wnsglobalservices144" for Indegene, Bosch and WNS, so roles already sent there came back as new (2026-12-19).
 */
const unglued = (key: string) => {
  const name = key.replace(/(limited|ltd|inc|llc|gmbh|group|global|services|solutions|technologies|\d+)+$/, '');
  return name.length >= 3 && !COMMON_FIRST.test(name) ? name : key;
};
export const firm = (company: string) => {
  const name = words(company);
  const first = name.split(' ')[0] || '';
  // "micro1:<job id>" is one micro1 job (one platform, many clients' roles): it never stands for another.
  const head = first.length >= 4 && !COMMON_FIRST.test(first) && !company.includes(':') ? first : '';
  const key = companyKey(company);
  const single = !name.includes(' ');
  return { key, head, single, bare: single && !company.includes(':') ? unglued(key) : key };
};
type Role = ReturnType<typeof role>;
type Firm = ReturnType<typeof firm>;

/** `small` as whole words inside `big`, when it is three words or more ("AI-Native Engineer" in "AI-Native Engineer, New Grad"). */
const inside = (small: string, big: string) =>
  small.split(' ').length >= 3 && (' ' + big + ' ').includes(' ' + small + ' ');
/**
 * A role read from a mail: the same title, or at the same level the same core ("AI Developer (Helsinki)", "AI
 * Developer - LLM Applications") or one title inside the other. A posting's own title must match exactly: one
 * company's "Software Engineer - Data Protection" is not its "Software Engineer - Winter Intern" (dry run, Dec 2026).
 */
export const loose = (x: Role, y: Role) =>
  x.title === y.title ||
  (x.level === y.level &&
    ((x.core.includes(' ') && x.core === y.core) || inside(x.title, y.title) || inside(y.title, x.title)));
/** The same key ("Mistral AI", "Mistral"), the same name in a board's handle (see unglued), or one name just the other's first word ("Clara", "Clara Lending"). */
export const sameFirm = (x: Firm, y: Firm) =>
  x.key === y.key || x.bare === y.bare || (!!x.head && x.head === y.head && (x.single || y.single));

/**
 * The other names of an employer, from the Kit's list of the same employer under two names: "Wexler = Spur; Acme =
 * Acme Labs". A role sent to one name is then held under the others too: Wexler's role came back as new under
 * "Spur" and was sent twice (2026-12-24). Pure.
 */
export function otherNames(same: string | null | undefined) {
  const groups = (same || '')
    .split(/[;\n]/)
    .map((g) => g.split('=').flatMap((n) => (n.trim() ? [{ name: n.trim(), f: firm(n) }] : [])))
    .filter((g) => g.length > 1);
  return (company: string): string[] => {
    const f = firm(company);
    return groups.flatMap((g) =>
      g.some((x) => sameFirm(x.f, f)) ? g.filter((x) => !sameFirm(x.f, f)).map((x) => x.name) : [],
    );
  };
}
/** The Kit's list for otherNames; '' when it cannot be read (the names then stand as they are). */
export async function sameEmployers(supabase: SupabaseClient, userId: string): Promise<string> {
  const { data } = await supabase.from('user_profiles').select('application_kit').eq('id', userId).maybeSingle();
  const same = (data as { application_kit?: { same_employers?: unknown } } | null)?.application_kit?.same_employers;
  return typeof same === 'string' ? same : '';
}

type Entry = Role & Firm & { a: Applied };
const indexes = new WeakMap<readonly Applied[], Map<string, Entry[]>>();

function indexOf(apps: readonly Applied[]) {
  const index = new Map<string, Entry[]>();
  const put = (k: string, e: Entry) => index.set(k, [...(index.get(k) ?? []), e]);
  for (const a of apps) {
    for (const company of [a.company, ...(a.also ?? [])]) {
      const e = { a, ...role(a.title), ...firm(company) };
      if (company === a.company) for (const key of a.keys ?? []) put('#' + key, e);
      // A mail that named no role says you applied there, not to which role: it holds nothing back.
      if (a.title === 'Application') continue;
      if (!e.title || !e.key) continue;
      put(e.key, e);
      if (e.head) put('^' + e.head, e);
      put('=' + e.bare, e);
    }
  }
  return index;
}
const indexed = (apps: readonly Applied[]) => {
  let index = indexes.get(apps);
  if (!index) indexes.set(apps, (index = indexOf(apps)));
  return index;
};

/**
 * The application that `title` at `company` repeats, or null: the same company (see sameFirm) and the same role, the
 * exact title for a role RADAR saw posted, `loose` for one read from a mail. Pure; each list is indexed once, so
 * calling it for thousands of jobs stays cheap.
 */
export function appliedTo(apps: readonly Applied[], company: string, title: string): Applied | null {
  const index = indexed(apps);
  const f = firm(company);
  const r = role(title);
  const near = [
    ...(index.get(f.key) ?? []),
    ...(index.get('=' + f.bare) ?? []),
    ...(f.head ? (index.get('^' + f.head) ?? []) : []),
  ];
  return near.find((e) => sameFirm(e, f) && (e.a.gmail ? loose(e, r) : e.title === r.title))?.a ?? null;
}

/**
 * The application that sending this job would repeat, or null: one to the same posting, whatever link led there and
 * whatever it was called there, else one to the same role (appliedTo). For a job about to be opened, where its links
 * are known; a title alone let "AI Engineer (Remote)" from a job board through to the form "AI Engineer" had gone to.
 */
export function repeatOf(apps: readonly Applied[], job: Listing): Applied | null {
  const r = role(job.title);
  // Every role a Hacker News post names carries the post's one link: unless that is a posting on an ATS, the role has
  // to agree too.
  const post = job.companies?.ats_provider === 'hackernews';
  for (const url of [job.resolved_url, formUrlOf(job), job.apply_url]) {
    const key = postingKey(url);
    const same = key ? indexed(apps).get('#' + key) : undefined;
    const hit = same?.find((e) => !post || !!atsFromUrl(url!) || loose(e, r));
    if (hit) return hit.a;
  }
  return appliedTo(apps, job.employer || job.companies?.name || '', job.title);
}

const one = <T>(x: T | T[]): T => (Array.isArray(x) ? x[0] : x);

/** Every application you have, as appliedTo and repeatOf read them (1,000 a request, PostgREST's cap). */
export async function loadApplied(supabase: SupabaseClient, userId: string): Promise<Applied[]> {
  const other = otherNames(await sameEmployers(supabase, userId));
  const out: Applied[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('match_scores')
      .select(
        'id, job_id, stage, applied_at, jobs!inner(title, employer, external_id, apply_url, resolved_url, companies!inner(name, ats_provider, ats_identifier))',
      )
      .eq('user_id', userId)
      .eq('status', 'applied')
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error('Reading your applications failed: ' + error.message);
    for (const m of data || []) {
      const row = one(m.jobs) as unknown as Omit<Listing, 'companies'> & { companies: unknown };
      const j = { ...row, companies: one(row.companies) as NonNullable<Listing['companies']> };
      out.push({
        id: m.id,
        job_id: m.job_id,
        company: j.employer || j.companies.name,
        title: j.title,
        gmail: j.apply_url === MAIL_JOB_URL,
        stage: m.stage,
        applied_at: m.applied_at,
        keys: postingKeys({ ...j, form_url: formUrlOf(j) }),
        also: other(j.employer || j.companies.name),
      });
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}
