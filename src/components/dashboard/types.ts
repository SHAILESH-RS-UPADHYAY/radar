import type { MatchStatus, Stage } from '@/types';
import type { Tone } from '@/components/hud/Hud';
import { MAIL_ONLY } from '@/lib/apply/lane';
import type { Source } from '@/lib/apply/origin';
import type { Kind } from '@/lib/outreach/entry';
import { originOf, sourceTitle } from '@/lib/vault/filters';

/** One row from GET /api/dashboard. */
export interface MatchedJob {
  id: string;
  score: number;
  reasoning: string;
  matching_skills: string[];
  missing_skills: string[];
  section: string;
  status: MatchStatus;
  auto_saved: boolean;
  status_changed_at: string | null;
  first_seen_at: string | null;
  stage: Stage | null;
  stage_changed_at: string | null;
  applied_at: string | null;
  notes: string | null;
  /** Who knew of this application first, and who found it later (migration 053; null before it). */
  source?: Source | null;
  other_sources?: Source[];
  /** What the outreach log calls this application, when it is listed there. */
  apply_kind?: Kind;
  /** Why this job abroad is under MAYBE rather than the main feed (no visa or relocation stated). */
  maybe?: string | null;
  /** Its JD says no sponsorship or asks for a language: listed at the bottom of MAYBE. */
  maybe_low?: boolean;
  /** You moved it from MAYBE to the main feed: why it was there. */
  back?: string;
  /** The posting gives no years, and Preferences set a maximum: the card says so. */
  exp_unstated?: boolean;
  /** At a company on the AI list, or a role only AI teams have (ai_feeds flag). */
  ai?: boolean;
  /** The tailored resume that went out with this application (migration 006). */
  resume_version_id: string | null;
  /** Newest thing RADAR learned about this application, e.g. a recruiter reply read from Gmail (migration 006). */
  last_event: OpsEvent | null;
  /** Up to five recruiter mails and RADAR events, newest first (the first is `last_event`). */
  events?: OpsEvent[];
  job: {
    id: string;
    title: string;
    location: string;
    work_type: string | null;
    skills: string[];
    apply_url: string;
    /** Where the application form itself is (Greenhouse embed, Lever /apply…): what one-click apply opens. */
    form_url: string;
    /** The employer's own posting found for a board job (POST /api/apply/resolve). */
    resolved_url?: string | null;
    department: string | null;
    posted_at: string | null;
    is_active: boolean;
    experience_required: string | null;
    salary_min: number | null;
    salary_max: number | null;
    salary_currency: string | null;
    /** 'month' and 'year' figures are stored as a year's pay; 'hour' as an hour's; null on rows before migration 032. */
    salary_period?: 'year' | 'month' | 'hour' | null;
    /** A job abroad whose JD offers a visa or relocation. */
    offer?: 'visa' | 'relocation' | null;
    /** provider: where RADAR read the job (an ATS like greenhouse, a job board like remotive). */
    company: { name: string; source: string | null; category: string; provider?: string | null };
  };
}

export interface OpsEvent {
  source: 'gmail' | 'radar' | 'user';
  kind: string;
  summary: string;
  occurred_at: string;
  /** The Gmail message, for a reply read from your inbox. */
  url?: string | null;
}

/** One row of GET /api/overclock: a tailored resume, scores only. */
export interface TailoredSummary {
  id: string;
  job_id: string;
  base_score: number | null;
  projected_score: number | null;
  created_at: string;
  jobs?: { title: string; employer: string | null; companies: { name: string } | null } | null;
}

/** Where OVERCLOCK's near-miss band starts; it ends just under your Vault bar. */
export const OVERCLOCK_MIN = 50;

export type MatchAction = 'SAVE' | 'REMOVE_SAVE' | 'REMOVE_APPLY' | 'DISMISS' | 'MARK_APPLIED';

/** Removing from the Vault dismisses the job so auto-vault never brings it back. */
export const ACTION_STATUS: Record<MatchAction, MatchStatus> = {
  SAVE: 'saved',
  REMOVE_SAVE: 'dismissed',
  REMOVE_APPLY: 'saved',
  DISMISS: 'dismissed',
  // You applied outside RADAR: it goes to C2 · OPS and counts toward the company's two.
  MARK_APPLIED: 'applied',
};

export function formatSalary(
  job: Pick<MatchedJob['job'], 'salary_min' | 'salary_max' | 'salary_currency' | 'salary_period'>,
): string | null {
  if (!job.salary_min && !job.salary_max) return null;
  // A known period: the figures are a year's (month) or an hour's, stored that way when the job was read.
  if (job.salary_period) {
    const sign = ({ INR: '₹', USD: '$', EUR: '€', GBP: '£' } as Record<string, string>)[job.salary_currency || ''];
    const nums = [job.salary_min, job.salary_max].filter((n): n is number => !!n);
    const k = (n: number) => (n >= 1000 ? Math.round(n / 1000) + 'k' : String(Math.round(n)));
    const money = (list: number[]) =>
      (sign ?? (job.salary_currency ? job.salary_currency + ' ' : '')) + list.map(k).join('–');
    if (job.salary_period === 'hour') return money(nums) + '/hr';
    if (job.salary_period === 'month') return money(nums.map((n) => n / 12)) + '/mo';
    if (job.salary_currency === 'INR')
      return nums.map((n) => String(Math.round((n / 100_000) * 10) / 10)).join('–') + ' LPA';
  }
  // Indian pay reads in lakhs per annum: 1800000–2600000 → "18–26 LPA". Under ₹2 lakh it is a month's (payLpa).
  const top = Math.max(job.salary_min || 0, job.salary_max || 0);
  const inr = [job.salary_min, job.salary_max].filter((n): n is number => !!n);
  if (job.salary_currency === 'INR' && top >= 200_000)
    return inr.map((n) => String(Math.round((n / 100_000) * 10) / 10)).join('–') + ' LPA';
  if (job.salary_currency === 'INR' && top >= 5_000)
    return '₹' + inr.map((n) => Math.round(n / 1000) + 'k').join('–') + '/mo';
  const fmt = (n: number) => (n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));
  const parts = [job.salary_min, job.salary_max].filter((n): n is number => !!n).map(fmt);
  return (job.salary_currency ? job.salary_currency + ' ' : '') + parts.join(' – ');
}

const BOARDS = new Set([
  'adzuna',
  'hackernews',
  'remotive',
  'remoteok',
  'arbeitnow',
  'himalayas',
  'jobicy',
  'fourdayweek',
  'themuse',
  'jooble',
  'weworkremotely',
  'workingnomads',
]);
/** The site behind a link, for pages RADAR did not read from a feed of its own ("Your finds"). */
const SITES: [RegExp, string][] = [
  [/(^|\.)ashbyhq\.com$/, 'Ashby'],
  [/(^|\.)greenhouse\.io$/, 'Greenhouse'],
  [/(^|\.)lever\.co$/, 'Lever'],
  [/(^|\.)workable\.com$/, 'Workable'],
  [/(^|\.)smartrecruiters\.com$/, 'SmartRecruiters'],
  [/(^|\.)myworkdayjobs\.com$/, 'Workday'],
  [/(^|\.)recruitee\.com$/, 'Recruitee'],
  [/(^|\.)teamtailor\.com$/, 'Teamtailor'],
  [/(^|\.)indeed\.[a-z.]+$/, 'Indeed'],
  [/(^|\.)linkedin\.com$/, 'LinkedIn'],
];
function siteOf(url: string | null | undefined): string | null {
  try {
    const host = new URL(url || '').hostname.replace(/^www\./, '');
    return SITES.find(([re]) => re.test(host))?.[1] ?? host;
  } catch {
    return null;
  }
}
/**
 * Where a job came from, said plainly: "ASHBY · ATS API", "INDEED · YOUR ALERT EMAIL → GREENHOUSE",
 * "GMAIL · FOUND IN YOUR INBOX", "WORKABLE · YOUR FIND".
 */
export function sourceLabel(job: MatchedJob['job']): string | null {
  const p = job.company.provider || 'custom';
  if (MAIL_ONLY.test(job.apply_url) && !job.resolved_url) return 'GMAIL · FOUND IN YOUR INBOX';
  if (p === 'custom') {
    const site = siteOf(job.resolved_url || job.apply_url);
    return (site ? site.toUpperCase() + ' · ' : '') + 'YOUR FIND';
  }
  const origin = originOf(p);
  const kind =
    origin === 'alert'
      ? 'YOUR ALERT EMAIL'
      : origin === 'board' || BOARDS.has(p)
        ? 'JOB BOARD'
        : ['workday', 'amazon', 'eightfold'].includes(p)
          ? 'CAREERS SITE'
          : 'ATS API';
  // A board or alert job RADAR resolved to the employer's own page: say where the form really was.
  const via = job.resolved_url && kind !== 'ATS API' ? siteOf(job.resolved_url) : null;
  return `${sourceTitle(p).toUpperCase()} · ${kind}` + (via ? ` → ${via.toUpperCase()}` : '');
}

/** Days since a date, or null without one. */
export function ageDays(iso: string | null, now = Date.now()): number | null {
  return iso ? (now - Date.parse(iso)) / 86_400_000 : null;
}

export function timeAgo(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null;
  const mins = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (Number.isNaN(mins)) return null;
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours + 'h ago';
  const days = Math.floor(hours / 24);
  if (days === 1) return '1 day ago';
  if (days < 30) return days + ' days ago';
  return Math.floor(days / 30) + ' mo ago';
}

const postedDays = (m: MatchedJob, now: number) =>
  m.job.posted_at ? (now - Date.parse(m.job.posted_at)) / 86_400_000 : Number.NaN;

/**
 * Today's 10: the Vault jobs to apply to first. Postings from the last 4 days lead (early applicants get read),
 * then the last two weeks, then the rest; score decides within each group. Unknown dates count as old.
 */
export function todaysTen(
  saved: MatchedJob[],
  now = Date.now(),
  /** 1 sinks a match below every 0 (e.g. a company you already applied to). */
  sunk: (m: MatchedJob) => number = () => 0,
): MatchedJob[] {
  const group = (m: MatchedJob) => {
    const days = postedDays(m, now);
    return days <= 4 ? 0 : days <= 14 ? 1 : 2;
  };
  return [...saved].sort((a, b) => sunk(a) - sunk(b) || group(a) - group(b) || b.score - a.score).slice(0, 10);
}

/** "NEW" for the first 4 days, then "6D", "3W"; empty when the posting date is unknown. */
export function postedTag(m: MatchedJob, now = Date.now()): string {
  const days = Math.floor(postedDays(m, now));
  if (Number.isNaN(days)) return '';
  return days <= 4 ? 'NEW' : days < 21 ? days + 'D' : Math.floor(days / 7) + 'W';
}

/** HUD palette: phosphor for strong, amber for maybe, dim below. Matches the default 70% vault bar. */
export function scoreColor(score: number): string {
  return score >= 70 ? '#00FF41' : score >= 40 ? '#FACC15' : '#7B9481';
}

/** The same bands by name: a hook for looks, which ink a score in their own colours (src/app/looks.css). */
export const scoreBand = (score: number) => (score >= 70 ? 'hi' : score >= 40 ? 'mid' : 'low');

// ---- C2 · OPS ----

export const STAGE_META: Record<Stage, { label: string; tone: Tone }> = {
  applied: { label: 'APPLIED', tone: 'info' },
  screening: { label: 'SCREENING', tone: 'warn' },
  interview: { label: 'INTERVIEW', tone: 'ok' },
  offer: { label: 'OFFER', tone: 'ok' },
  rejected: { label: 'REJECTED', tone: 'alert' },
  withdrawn: { label: 'WITHDRAWN', tone: 'idle' },
};
export const ACTIVE_STAGES: Stage[] = ['applied', 'screening', 'interview', 'offer'];
export const CLOSED_STAGES: Stage[] = ['rejected', 'withdrawn'];

const FOLLOW_UP_DAYS = 7;
const GHOST_DAYS = 14;

export interface OpsSignal {
  tone: Tone;
  label: string;
  hint: string;
}

/**
 * What RADAR can tell about an application without access to the employer's system: whether the posting
 * is still up (checked every scan) and how long it has been waiting on the employer.
 */
/** "Your finds" are stored inactive so the scanner skips them; they are not closed postings. */
export const postingClosed = (job: MatchedJob['job']) => !job.is_active && job.company?.source !== 'Your finds';

export function opsSignals(m: MatchedJob, now = Date.now()): OpsSignal[] {
  const signals: OpsSignal[] = [];
  if (postingClosed(m.job)) {
    signals.push({
      tone: 'alert',
      label: 'POSTING CLOSED',
      hint: 'The employer took the listing down, so it is likely filled or paused.',
    });
  }
  const waiting = m.stage === 'applied' || m.stage === 'screening';
  const since = Date.parse(m.stage_changed_at || m.applied_at || '');
  if (waiting && !Number.isNaN(since)) {
    const days = Math.floor((now - since) / 86_400_000);
    if (days >= GHOST_DAYS) {
      signals.push({
        tone: 'warn',
        label: 'GHOSTED · ' + days + 'D',
        hint: 'No movement in ' + days + ' days. Follow up once, then move on.',
      });
    } else if (days >= FOLLOW_UP_DAYS) {
      signals.push({ tone: 'info', label: 'FOLLOW UP', hint: days + ' days without news: a short check-in helps.' });
    }
  }
  return signals;
}

/**
 * OPS://LEDGER: every application at a glance. How many (all time, today on your calendar, the last 7 days), how far
 * they got, how each was sent (on a job RADAR found, or caught from a Gmail thank-you mail), and where each job came
 * from, most first. Pure.
 */
export function opsLedger(applied: MatchedJob[], now = Date.now()) {
  const at = (stages: Stage[]) => applied.filter((m) => stages.includes(m.stage || 'applied')).length;
  const sent = (m: MatchedJob) => Date.parse(m.applied_at || '');
  const today = new Date(now).toDateString();
  const sources = new Map<string, number>();
  for (const m of applied) {
    const name = (sourceLabel(m.job) || 'UNKNOWN').split(' · ')[0];
    sources.set(name, (sources.get(name) || 0) + 1);
  }
  const fromGmail = applied.filter((m) =>
    m.source ? m.source === 'gmail' : MAIL_ONLY.test(m.job.apply_url) && !m.job.resolved_url,
  ).length;
  const byHand = applied.filter((m) => m.source === 'manual').length;
  return {
    total: applied.length,
    today: applied.filter((m) => new Date(sent(m) || 0).toDateString() === today && !!sent(m)).length,
    week: applied.filter((m) => now - sent(m) <= 7 * 86_400_000).length,
    heardBack: at(['screening', 'interview', 'offer', 'rejected']),
    interviews: at(['interview', 'offer']),
    offers: at(['offer']),
    onRadar: applied.length - fromGmail - byHand,
    fromGmail,
    byHand,
    sources: [...sources].sort((a, b) => b[1] - a[1]),
  };
}
