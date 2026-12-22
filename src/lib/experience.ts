// The years a job asks for, read one way for every list: the EXP chip (the bucket stored at scrape time), the Vault,
// Discovery, Ghost Mode and Recon. A range counts by its low end ("2-5 years" asks 2). When a JD asks several times,
// the highest of those asks counts ("1+ years with LLMs" beside "5+ years of software" asks 5). An ask marked
// preferred, ideal, a bonus or a plus, in its own sentence or under a "Nice to have" heading, is not a requirement.
import type { ExperienceLevel } from '@/types';

export interface Years {
  /** The fewest whole years the job requires; null when it does not say. */
  min: number | null;
  /** That ask as written, tidied: "3–5 yrs", "2+ yrs", "1 yr", "Fresher"; null when it does not say. */
  text: string | null;
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
// "three (3) years", "two years", "three to five years": a number word right before a years word, a range or a plus.
const NUMBER_WORD = new RegExp(
  `\\b(${NUMBER_WORDS.join('|')})\\b(?:\\s*\\(\\d{1,2}\\))?(?=\\s*(?:\\+|plus\\b|or more\\b|-|–|—|to\\b|years?\\b|yrs?\\b))`,
  'gi',
);
// "3+ years", "0 - 2 Yrs", "2 to 5 years", "3 or more years", "0-1 yr", "1.5 years". Months are left out: "6 months"
// is an internship or a contract far more often than an ask, and it never takes an ask past 2 years.
const ASK =
  /(?<![\d.,])\b(\d{1,2}(?:\.\d+)?)(\s*\+|\s*plus\b|\s*or more\b)?\s*(?:(?:-|–|—|to)\s*(\d{1,2}(?:\.\d+)?)\s*\+?\s*)?(?:years?|yrs?)\b/gi;

// A number that is not your experience. After it: the company's age, vesting, a contract or bond, an age limit, a
// degree's length, the company's history.
const NOT_ASK_AFTER =
  /^[^.\n]{0,24}?\b(?:old|older|of age|ago|vest\w*|cliff|contract|bond|warranty|anniversary|degree|bachelor\w*|course|program|history|legacy|heritage|excellence|innovation|combined|collective|in business|in the market|in operation)\b/i;
// Before it: "over the past 5 years", "bond of 2 years", "age limit: 21 to 28 years", "B.Tech (4 years)", "we have
// been building this for 8 years", "our 15 years of experience".
const NOT_ASK_BEFORE = new RegExp(
  [
    String.raw`\b(?:last|past|next|every|founded|for more than|for over|vest\w*(?: \w+)? over)\s*$`,
    String.raw`\b(?:bond|agreement|contract|commitment|duration|tenure|probation|notice period|validity|internship)(?: period)?(?: of| is| for)?\W{0,3}$`,
    String.raw`\bage(?:d| limit| group| range| criteria)?(?: of| is| between)?\W{0,3}$`,
    String.raw`(?:\bb\.?\s?tech|\bm\.?\s?tech|\bb\.?e|\bbachelor(?:'|’)?s?|\bmaster(?:'|’)?s?|\bdegree|\bdiploma|\bmba|\bmca|\bbca|\bb\.?sc|\bm\.?sc)\W{0,4}$`,
    String.raw`\b(?:we|we(?:'|’)ve|company|team|firm|startup) (?:has |have )?been \w+(?: \w+){0,3} for(?: over| more than| nearly| almost)?\s*$`,
    String.raw`\b(?:our|we have|we(?:'|’)ve|we bring|(?:company|firm|team|organi[sz]ation) has)(?: over| more than| nearly| almost| about)?\s*$`,
    String.raw`\b(?:been around|in business|in the market|in operation) for(?: over| more than| nearly| almost)?\s*$`,
  ].join('|'),
  'i',
);
// "With over 15 years of experience, we build software for banks": the company's record, not an ask.
const COMPANY_BEFORE = /\bwith(?: over| more than| nearly| almost| about)?\s*$/i;
const COMPANY_AFTER = /^[^.\n]{0,40}?,\s*(?:we|our|the company|the firm)\b/i;
// "Up to 2 years", "less than 2 years", "Fresher to 2 years", "6 months to 2 years": the ask starts at zero.
const FROM_ZERO =
  /(?:\b(?:up ?to|less than|under|below|max(?:imum)?(?: of)?|no more than|not more than)|\b(?:freshers?|entry[- ]level)\s*(?:-|–|—|to|\/)|\b\d{1,2}\s*(?:months?|mos?)\s*(?:-|–|—|to))\s*$/i;

// Words that make an ask a wish. "Desired" is not one: "Desired Candidate Profile" heads the real requirements on
// Indian boards.
const WISH_WORDS = String.raw`prefer(?:red|ably|ence|s)?|ideally|nice[- ]to[- ]haves?|good[- ]to[- ]haves?|bonus|(?:a|big|huge|added|definite) plus|pluses|(?:an |added )?advantage(?:ous)?|desirable|would be (?:great|nice|good|helpful)|we(?:'|’)?d love|would love|even better|extra credit|stand out`;
const WISH_BEFORE = new RegExp(String.raw`\b(?:${WISH_WORDS})\b`, 'i');
// After the ask, "not required" counts too ("5+ years preferred but not required"). Before it, it does not: "a degree
// is not required, but 3+ years of experience is".
const WISH_AFTER = new RegExp(
  String.raw`\b(?:${WISH_WORDS}|not (?:required|mandatory|necessary|a must|essential)|optional)\b`,
  'i',
);
// "preferably in fintech" names the domain, not the years.
const WISH_FOR_DOMAIN = /\b(?:preferably|ideally)\s+(?:in|with|at|on|using|for|from|within|a|an|the)\b/gi;

// Titles that say how early in a career a role is. An intern title wins over any years its JD states (those are
// coursework); a junior one gives way to them.
const FRESHER_TITLE = /\b(?:intern|internship|trainee|apprentice|new grad|graduate|fresher|entry[- ]level)\b/i;
const JUNIOR_TITLE = /\b(?:junior|jr\.?|associate)\b/i;
const FRESHER_JD =
  /\b(?:freshers?|fresh graduates?|new grads?|new graduates?|recent (?:college )?graduates?|entry[- ]level|no (?:prior |previous )?(?:work )?experience (?:is )?(?:required|needed|necessary))\b/gi;
// "Freshers need not apply", "not an entry-level role", "you will mentor new grads".
const REFUSED_BEFORE =
  /\b(?:no|not|non|don'?t|do not|never|isn'?t|aren'?t|cannot|can'?t|mentor\w*|coach\w*|manag\w*|lead\w*)\W+(?:\w+\W+){0,2}$/i;
const REFUSED_AFTER = /^\W*(?:\w+\W+){0,2}?(?:need not|not|don'?t|do not|cannot|can'?t)\b/i;

const yrs = (lo: string, hi: string | null, plus: boolean) =>
  hi !== null ? `${lo}–${hi} yrs` : `${lo}${plus ? '+' : ''} ${lo === '1' && !plus ? 'yr' : 'yrs'}`;

/** A line that can start a section: short, not a bullet, not a sentence, no years in it. */
const isHeading = (line: string) =>
  !!line &&
  line.length <= 80 &&
  !/^(?:[•*·▪◦‣–-]|\d{1,2}[.)]\s)/.test(line) &&
  !/[.!]$/.test(line) &&
  // match(), not test(): test() on a /g regex moves lastIndex, and the next matchAll would start after the first ask.
  !line.match(ASK);

/** A heading for wishes: "Nice to have", "Preferred qualifications:", "Bonus points". "Bachelor's degree preferred"
 * is a requirement line, so the wish has to open the heading unless the heading ends in a colon. */
function isWishHeading(line: string) {
  const m = WISH_AFTER.exec(line.replace(/^\W+/, ''));
  return !!m && (m.index <= 12 || /[:?]$/.test(line));
}

/** The fewest years a job requires, from its title and JD (HTML or plain text). Pure. */
export function requiredYears(title: string, description = ''): Years {
  if (FRESHER_TITLE.test(title)) return { min: 0, text: 'Fresher' };
  const text = description
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>|<\/?(?:p|div|li|ul|ol|h[1-6]|tr|section)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(NUMBER_WORD, (_, word: string) => String(NUMBER_WORDS.indexOf(word.toLowerCase())));

  let best: Years | null = null;
  let wishes = false; // under a "Nice to have" style heading
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (isHeading(line)) {
      wishes = isWishHeading(line);
      continue;
    }
    if (wishes) continue;
    for (const sentence of line.split(/(?<=[.;!?])\s+/)) {
      const asks = [...sentence.matchAll(ASK)];
      asks.forEach((m, i) => {
        const end = m.index! + m[0].length;
        const before = sentence.slice(i ? asks[i - 1].index! + asks[i - 1][0].length : 0, m.index!).slice(-60);
        const rest = sentence.slice(end);
        // Up to the next number: "3+ years (5+ preferred)" is a 3-year ask.
        const after = sentence.slice(end, asks[i + 1]?.index).split(/\d/)[0];
        const lo = Math.floor(parseFloat(m[1]));
        const hi = m[3] ? parseFloat(m[3]) : null;
        if (lo > 20 || (hi !== null && (hi > 20 || hi < lo))) return;
        if (NOT_ASK_AFTER.test(rest) || NOT_ASK_BEFORE.test(before)) return;
        if (COMPANY_BEFORE.test(before) && COMPANY_AFTER.test(rest)) return;
        if (WISH_BEFORE.test(before) || WISH_AFTER.test(after.replace(WISH_FOR_DOMAIN, ''))) return;
        const fromZero = FROM_ZERO.test(before);
        const min = fromZero ? 0 : lo;
        if (best && best.min! >= min) return;
        best = { min, text: fromZero ? yrs('0', m[3] ?? m[1], false) : yrs(m[1], m[3] ?? null, !!m[2]) };
      });
    }
  }
  if (best) return best;
  if (JUNIOR_TITLE.test(title)) return { min: 0, text: yrs('0', '1', false) };
  for (const m of text.matchAll(FRESHER_JD)) {
    const before = text
      .slice(Math.max(0, m.index! - 40), m.index!)
      .split(/[.!?\n]/)
      .pop()!;
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 30);
    if (!REFUSED_BEFORE.test(before) && !REFUSED_AFTER.test(after)) return { min: 0, text: 'Fresher' };
  }
  return { min: null, text: null };
}

// The owner's list (2026-12-22: Senior, Sr., Lead, Staff, Principal, Manager, Head, Director, Architect) with its
// plain variants (Snr, Leader, Mgr, Chief, VP) and the levels RADAR already read as senior (III, IV, L4 and up).
const SENIOR =
  /\b(?:senior|sr|snr|lead|leader|staff|principal|manager|mgr|head|director|architect|chief|vp|vice president|iii|iv|l[4-9]|level [4-9])\b/i;

/**
 * A title that names a senior level. "Member of Technical Staff" is OpenAI's and Anthropic's title for every
 * engineer, so its "Staff" is not a level; "Founding Engineer" has none of the words. Pure.
 */
export const seniorTitle = (title: string) =>
  SENIOR.test(title.replace(/\bmember of (?:the )?technical staff\b/gi, ''));

/**
 * Why a job is out for someone who wants roles asking at most `max` years: it asks more ('years'), or its title is
 * a senior one ('title'). The title rule holds below a 5-year maximum only: with 5 years you may want Senior roles.
 * Null keeps the job; a kept job whose JD states no years (min null) is the caller's to tag "exp not stated". Pure.
 */
export function overMax(title: string, min: number | null, max: number): 'years' | 'title' | null {
  if (min !== null && min > max) return 'years';
  return max < 5 && seniorTitle(title) ? 'title' : null;
}

// As bucketOf below fills them: 1-3 holds asks of 2, 3-5 asks of 3 to 5, 5+ asks of 6 and up.
const BUCKET_MIN: Record<ExperienceLevel, number> = { fresher: 0, '0-1': 0, '1-3': 2, '3-5': 3, '5+': 6 };

/** The fewest years a job in a stored bucket (jobs.experience_required) asks for, for lists that hold no JD. Pure. */
export const bucketMin = (b: string | null | undefined): number | null =>
  b && b in BUCKET_MIN ? BUCKET_MIN[b as ExperienceLevel] : null;

/** overMax for a list that holds no JD: by the job's stored bucket. `max` null: any. Pure. */
export const overMaxStored = (title: string, bucket: string | null | undefined, max: number | null | undefined) =>
  max == null ? null : overMax(title, bucketMin(bucket), max);

/** The bucket stored with a job at scrape time. Pure. */
export function bucketOf({ min, text }: Years): ExperienceLevel | null {
  if (min === null) return null;
  if (text === 'Fresher') return 'fresher';
  return min <= 1 ? '0-1' : min <= 2 ? '1-3' : min <= 5 ? '3-5' : '5+';
}
