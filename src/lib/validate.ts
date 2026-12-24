// Input rules shared by API routes and the browser. No server-only imports, so pages can use it too.

import type { ApplicationKit, Portfolio } from '@/types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

export const MAX_PROJECTS = 12;

/** "github.com/asha" → "https://github.com/asha"; '' stays ''; null when it is not a web address. */
export function cleanUrl(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    return url.href.slice(0, 300);
  } catch {
    return null;
  }
}

/** A portfolio as sent by the browser → the stored shape, or the reason it cannot be saved. */
export function cleanPortfolio(input: unknown): Portfolio | string {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Portfolio = { portfolio: '', github: '', linkedin: '', website: '', projects: [] };
  for (const key of ['portfolio', 'github', 'linkedin', 'website'] as const) {
    const url = cleanUrl(o[key]);
    if (url === null) return `${key[0].toUpperCase() + key.slice(1)}: that is not a web address.`;
    out[key] = url;
  }
  const projects = Array.isArray(o.projects) ? o.projects : [];
  for (const p of projects.slice(0, MAX_PROJECTS)) {
    const item = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 60) : '';
    const url = cleanUrl(item.url);
    if (url === null) return `"${name || 'Project'}": that link is not a web address.`;
    if (!name && !url) continue;
    const note = typeof item.note === 'string' ? item.note.trim().slice(0, 160) : '';
    out.projects.push({ name: name || new URL(url!).hostname, url: url!, note });
  }
  return out;
}

const EMPTY_KIT: ApplicationKit = {
  phone: '',
  current_company: '',
  current_title: '',
  notice_period: '',
  current_ctc: '',
  expected_ctc: '',
  expected_eur: '',
  expected_usd: '',
  currency: '',
  work_authorization: '',
  needs_sponsorship: '',
  willing_to_relocate: '',
  flexible_shifts: '',
  remote_ok: '',
  ai_consent: '',
  gender: '',
  pronouns: '',
  veteran_status: '',
  disability_status: '',
  voice_notes: '',
  my_story: '',
  cover_letter: '',
  deal_breakers: '',
  languages: '',
  same_employers: '',
  education_start: '',
  education_end: '',
};

/** How a question is remembered: the same words, whatever their case, punctuation or asterisks. */
/** A question whose answer belongs to one job (a cover letter, "why us?"): never learned, never reused elsewhere. */
export const JOB_SPECIFIC =
  /cover ?letter|motivation letter|additional information|anything else|^\s*why [a-z0-9&.' -]{2,40}\??\s*$|why (do you want|are you (interested|excited)|would you like|join|us\b)|why .{0,30}\b(company|team|role)\b|interest(s|ed)? you (about|in) (this|the|our)/i;

export const learnKey = (question: string) =>
  question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 200);
// 200 until 2026-12-08: the owner had hit it, so every new answer pushed out an old one.
const MAX_LEARNED = 1000;

/**
 * The pay you get now, however it is asked: "current CTC", "present salary", "last drawn CTC", "CCTC", "current annual
 * cost to company", "CTC currently drawing". Tested on a lowercased label or a learn key.
 */
export const CURRENT_PAY =
  /\b(current(ly)?|present|existing|last drawn) ((annual|yearly|monthly|fixed|base|total|gross|net|in|hand|take|home|drawn|drawing|overall|cash) ){0,3}(ctc|salary|compensation|pay|package|remuneration|cost to company)|\bcctc\b|\b(ctc|salary) (you are )?(currently )?(drawing|drawn)\b/;
/** A yearly pay figure in lakhs: "3.84", "3.84 LPA (INR 3,84,000 a year)", "INR 4,50,000" → 4.5. 0 for anything else. */
export function yearlyLakhs(text: string): number {
  const m =
    /^\s*(?:inr|rs\.?|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:lpa|lakhs?|lacs?|l)?\s*(?:p\.?a\.?|per annum|(?:a|per) year|annually)?\s*(?:\(.*\))?\s*$/i.exec(
      text || '',
    );
  const n = m ? Number(m[1].replace(/,/g, '')) : 0;
  return n >= 100_000 ? n / 100_000 : n > 0 && n < 200 ? n : 0;
}
/**
 * A yearly current-pay figure another form was taught that is not the kit's own ("4.5" beside a kit that says 3.84).
 * Your current pay has one home, the kit's field, so such an answer is dropped wherever a kit is read or saved
 * (owner, 2026-12-21). A month's in-hand figure is another question and stays.
 */
export const stalePay = (question: string, answer: string, kitNow: string) => {
  const [mine, theirs] = [yearlyLakhs(kitNow), yearlyLakhs(answer)];
  return (
    !!mine && !!theirs && theirs !== mine && CURRENT_PAY.test(question) && !/month|in hand|take home/.test(question)
  );
};

/** An Application Kit from the browser (or the database) → every field present, trimmed and capped. */
// The extension panel's own text (learned by mistake before 1.9.2; browser autofill put it in forms on 8 Dec 2026).
const PANEL_TEXT = /^\s*(radar( remembers)?|type here: fills the form, radar remembers)\s*$/i;

export function cleanKit(input: unknown): ApplicationKit {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const text = (k: keyof ApplicationKit, max = 120) =>
    typeof o[k] === 'string' ? (o[k] as string).trim().slice(0, max) : '';
  const YES_NO = ['needs_sponsorship', 'willing_to_relocate', 'flexible_shifts', 'remote_ok', 'ai_consent'] as const;
  const yesNo = (k: (typeof YES_NO)[number]): '' | 'yes' | 'no' => (o[k] === 'yes' || o[k] === 'no' ? o[k] : '');
  const kit = { ...EMPTY_KIT };
  type YesNoKey = (typeof YES_NO)[number];
  for (const k of Object.keys(EMPTY_KIT) as Exclude<keyof ApplicationKit, 'learned'>[]) {
    if ((YES_NO as readonly string[]).includes(k)) kit[k as YesNoKey] = yesNo(k as YesNoKey);
    else
      (kit as Record<string, unknown>)[k] = text(
        k,
        k === 'cover_letter'
          ? 5000
          : k === 'voice_notes' || k === 'my_story'
            ? 1500
            : k === 'same_employers'
              ? 600
              : k === 'work_authorization' || k === 'deal_breakers'
                ? 200
                : 120,
      );
  }
  for (const k of ['education_start', 'education_end'] as const)
    if (!/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(kit[k])) kit[k] = '';
  // What you taught RADAR on forms (never the panel's own words, which browser autofill once fed back): kept through every save, so a Settings edit never forgets it.
  if (o.learned && typeof o.learned === 'object') {
    const learned = Object.entries(o.learned as Record<string, unknown>)
      .filter(
        (e): e is [string, string] =>
          typeof e[1] === 'string' && !!e[1].trim() && !!learnKey(e[0]) && !PANEL_TEXT.test(e[1]),
      )
      .filter(([q, a]) => !stalePay(learnKey(q), a, kit.current_ctc))
      .slice(-MAX_LEARNED)
      .map(([q, a]) => [learnKey(q), a.trim().slice(0, 2000)]);
    if (learned.length) kit.learned = Object.fromEntries(learned);
  }
  return kit;
}

/** Dream companies a profile can pick; every open role at them is scored on each scan. */
export const MAX_DREAM_COMPANIES = 50;

// Vercel refuses request bodies over 4.5 MB before the route runs, so the limit sits below that.
export const MAX_RESUME_BYTES = 4 * 1024 * 1024;

/** Why a file cannot be used as a resume, or null when it can. */
export function resumeProblem(file: { name: string; size: number; type: string }): string | null {
  if (!file.size) return 'The file is empty.';
  if (file.size > MAX_RESUME_BYTES) return 'Resume must be under 4 MB.';
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))
    return 'Only PDF resumes are supported.';
  return null;
}
