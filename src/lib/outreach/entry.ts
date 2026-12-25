// The outreach log's words and its one rule: the same act is never logged twice. Shared by the API, the page, the
// import and the guide. Pure, so the browser can use it too.
import { z } from 'zod';

export const KINDS = [
  'linkedin_dm',
  'linkedin_connect',
  'linkedin_apply',
  'yc_apply',
  'careers_apply',
  'cold_mail',
  'gmail_draft',
  'followup',
  'other',
] as const;
export type Kind = (typeof KINDS)[number];
export const STATUSES = [
  'planned',
  'drafted',
  'sent',
  'applied',
  'replied',
  'interview',
  'rejected',
  'no_reply',
  'closed',
] as const;
export type Status = (typeof STATUSES)[number];

/** Nothing went out yet: such a row is a plan, and the act may still be done. */
export const NOT_DONE: readonly Status[] = ['planned', 'drafted'];
export const APPLIES: readonly Kind[] = ['linkedin_apply', 'yc_apply', 'careers_apply'];
/** What a row without a status is taken for. */
export const defaultStatus = (kind: Kind): Status =>
  APPLIES.includes(kind) ? 'applied' : kind === 'gmail_draft' ? 'drafted' : 'sent';
/** The act happened. A row closed without a send date was dropped before anything went out. */
export const wentOut = (e: { status: Status; sent_at: string | null }) =>
  !NOT_DONE.includes(e.status) && (e.status !== 'closed' || !!e.sent_at);

export const KIND_LABEL: Record<Kind, string> = {
  linkedin_dm: 'LinkedIn DM',
  linkedin_connect: 'LinkedIn connect',
  linkedin_apply: 'LinkedIn apply',
  yc_apply: 'YC apply',
  careers_apply: 'Careers apply',
  cold_mail: 'Cold mail',
  gmail_draft: 'Gmail draft',
  followup: 'Follow-up',
  other: 'Other',
};

const link = z
  .string()
  .trim()
  .max(1000)
  .transform((s) => (s && !/^[a-z][a-z\d+.-]*:/i.test(s) ? 'https://' + s : s))
  .refine((s) => !s || (/^https?:\/\//i.test(s) && URL.canParse(s)), 'Give a full http(s) link.');
const text = (max: number) => z.string().trim().max(max);
const when = z.union([z.iso.datetime({ offset: true }), z.iso.date()]);
const blank = <T extends z.ZodType>(t: T) => z.preprocess((v) => (v === '' ? null : v), t.nullish());

const fields = {
  person_name: blank(text(200)),
  person_role: blank(text(200)),
  person_profile_url: blank(link),
  person_email: blank(z.string().trim().toLowerCase().max(320).pipe(z.email())),
  company: blank(text(200)),
  company_domain: blank(text(200)),
  company_careers_url: blank(link),
  job_title: blank(text(300)),
  job_url: blank(link),
  message_summary: blank(text(500)),
  message_hash: blank(text(128)),
  sent_at: blank(when),
  followup_due: blank(z.iso.date()),
  last_reply_at: blank(when),
  notes: blank(text(4000)),
  tags: z.array(text(40)).max(20).optional(),
  done_by: text(80).optional(),
};
export const NewEntry = z
  .object({ kind: z.enum(KINDS), status: z.enum(STATUSES).optional(), ...fields })
  .strict()
  .refine((e) => e.person_name || e.person_profile_url || e.person_email || e.company || e.job_url, {
    message: 'Say who or what this was for: a profile link, an email, a job link, a company or a name.',
  });
export type NewEntry = z.infer<typeof NewEntry>;
export const EntryPatch = z
  .object({ kind: z.enum(KINDS).optional(), status: z.enum(STATUSES).optional(), ...fields })
  .strict()
  .refine((e) => Object.keys(e).length > 0, 'Nothing to change.');
export type EntryPatch = z.infer<typeof EntryPatch>;

/** A row as the API answers it. */
export interface Entry {
  id: string;
  kind: Kind;
  status: Status;
  person_name: string | null;
  person_role: string | null;
  person_profile_url: string | null;
  person_email: string | null;
  company: string | null;
  company_domain: string | null;
  company_careers_url: string | null;
  job_title: string | null;
  job_url: string | null;
  message_summary: string | null;
  message_hash: string | null;
  sent_at: string | null;
  followup_due: string | null;
  last_reply_at: string | null;
  notes: string | null;
  tags: string[];
  done_by: string;
  created_at: string;
  updated_at: string;
}
export const ENTRY_COLUMNS =
  'id, kind, status, person_name, person_role, person_profile_url, person_email, company, company_domain, ' +
  'company_careers_url, job_title, job_url, message_summary, message_hash, sent_at, followup_due, last_reply_at, ' +
  'notes, tags, done_by, created_at, updated_at';

const parse = (raw: string | null | undefined): URL | null => {
  const s = raw?.trim();
  if (!s) return null;
  try {
    return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : 'https://' + s);
  } catch {
    return null;
  }
};
const hostOf = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, '');
const pathOf = (u: URL) => {
  let p = u.pathname;
  try {
    p = decodeURIComponent(p);
  } catch {
    // a stray % stays as it is
  }
  return p.replace(/\/+/g, '/').replace(/\/$/, '');
};

/** One spelling per person: linkedin.com/in/name whatever the country host, the language or the tracking. */
export function profileKey(raw: string | null | undefined): string | null {
  const u = parse(raw);
  if (!u) return null;
  const host = hostOf(u);
  const path = pathOf(u).toLowerCase();
  if (/(^|\.)linkedin\.com$/.test(host)) {
    const who = path.match(/^(?:\/mwlite)?\/(in|pub|company|school)\/([^/]+)/);
    return who ? `linkedin.com/${who[1]}/${who[2]}` : 'linkedin.com' + path;
  }
  return host + path;
}

export const emailKey = (raw: string | null | undefined): string | null =>
  raw
    ?.trim()
    .toLowerCase()
    .replace(/^mailto:/, '')
    .replace(/\?.*$/, '') || null;

// What says who sent you, never which job it is.
const TRACKING =
  /^(utm_.*|ref|refid|referer|referrer|source|src|gh_src|lever-source.*|lever-origin|trk|trackingid|trackinginfo|lipi|mcid|cid|gclid|fbclid|from|position|pagenum|ebp|alternatechannel|origin|originalsubdomain|sid|jobboard|ashby_.*|_.*)$/i;

/** One spelling per job: its number on LinkedIn, Indeed and Greenhouse, otherwise the link without its tracking. */
export function jobUrlKey(raw: string | null | undefined): string | null {
  const u = parse(raw);
  if (!u) return null;
  const host = hostOf(u);
  if (/(^|\.)linkedin\.com$/.test(host)) {
    const id = u.searchParams.get('currentJobId') ?? pathOf(u).match(/^\/jobs\/view\/(?:.*-)?(\d{5,})$/)?.[1];
    if (id) return 'linkedin.com/jobs/' + id;
  }
  const jk = u.searchParams.get('jk') ?? u.searchParams.get('vjk');
  if (/(^|\.)indeed\.[a-z.]+$/.test(host) && jk) return 'indeed/' + jk.toLowerCase();
  const gh =
    u.searchParams.get('gh_jid') ?? (/greenhouse\.io$/.test(host) ? pathOf(u).match(/\/jobs\/(\d+)$/)?.[1] : null);
  if (gh) return 'greenhouse/' + gh;
  const path = pathOf(u)
    .replace(/\/(apply|application)$/i, '')
    .toLowerCase();
  const kept = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  return host + path + (kept.length ? '?' + new URLSearchParams(kept).toString().toLowerCase() : '');
}

const plain = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export const companyNameKey = (raw: string | null | undefined): string | null =>
  plain(raw).replace(/( (inc|llc|ltd|limited|gmbh|pvt|private|corp|co|plc|bv|ag|sa))+$/, '') || null;

type Keyed = Pick<NewEntry, 'kind'> & Partial<Omit<NewEntry, 'kind'>>;
/** The channel an act went through: a draft and the mail it becomes are one act, and so are two ways to one job. */
const LANE: Record<Kind, string> = {
  linkedin_dm: 'dm',
  linkedin_connect: 'connect',
  linkedin_apply: 'apply',
  yc_apply: 'apply',
  careers_apply: 'apply',
  cold_mail: 'mail',
  gmail_draft: 'mail',
  followup: 'followup',
  other: 'other',
};
/** The columns that find a row again, and the one that makes it single. Links first, then names. */
export function keysOf(e: Keyed) {
  const profile_key = profileKey(e.person_profile_url);
  const email_key = emailKey(e.person_email);
  const job_key = jobUrlKey(e.job_url);
  const company_key = companyNameKey(e.company);
  const lane = LANE[e.kind];
  const named = [company_key, plain(e.person_name), plain(e.job_title)].join('|');
  const job = job_key ?? (e.job_title && company_key ? named : null);
  const who = profile_key ?? email_key;
  const what =
    lane === 'apply'
      ? (job ?? named)
      : lane === 'mail'
        ? (email_key ?? profile_key ?? named)
        : lane === 'followup'
          ? // One follow-up per person and day: the second and third week's are acts of their own.
            `${who ?? job ?? named}@${(e.sent_at ?? e.followup_due ?? '').slice(0, 10)}`
          : lane === 'other'
            ? `${who ?? job ?? named}#${plain(e.message_summary)}`
            : (who ?? named);
  return { profile_key, email_key, job_key, company_key, dedupe_key: `${lane}:${what}`.slice(0, 1500) };
}
