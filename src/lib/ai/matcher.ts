// ============================
// RADAR — AI Job Matcher
// ============================
// Composite: 60% vector similarity + 40% skill overlap, then role, seniority (both ways) and location adjustments.

import { normalizeSkill } from '@/lib/scraper/utils';
import { canonicalCity, placeFit, regionOf } from '@/lib/geo/city-companies';

export interface MatchResult {
  score: number;
  reasoning: string;
  matchingSkills: string[];
  missingSkills: string[];
  section: 'dream' | 'recommended' | 'startup';
  /** The role asks for clearly more experience than you have; never auto-vaulted. */
  tooSenior: boolean;
}

// Cosine scores from the embedding model sit in a narrow band; stretch that band onto 0–100 so the score spreads
// out. The band belongs to the model (src/lib/ai/embeddings.ts EMBED_MODEL): multilingual-e5-large used 0.72–0.88;
// llama-text-embed-v2 puts a resume's top 400 jobs at about 0.48–0.63 (measured 2026-10-14), so 0.32–0.64.
// Tune after looking at real scores (the match pipeline logs the similarity range).
export const SIM_FLOOR = Number(process.env.RADAR_SIM_FLOOR || 0.32);
export const SIM_CEIL = Number(process.env.RADAR_SIM_CEIL || 0.64);

export function vectorToScore(similarity: number): number {
  const scaled = (similarity - SIM_FLOOR) / (SIM_CEIL - SIM_FLOOR);
  return Math.max(0, Math.min(1, scaled)) * 100;
}

export interface MatchInput {
  userSkills: string[];
  jobSkills: string[];
  /** null: no vector for the resume, so the title and the listed skills stand in for it (keyword matching). */
  vectorSimilarity: number | null;
  isDreamCompany: boolean;
  companyCategory: string;
  userIsFresher: boolean;
  userExperienceYears: number;
  jobExperience: string | null;
  /** User target cities; "Remote" means remote roles are welcome. Empty = no location preference. */
  userCities?: string[];
  jobLocation?: string | null;
  jobWorkType?: string | null;
  /** Roles the user is aiming for, e.g. ["AI Engineer", "Software Engineer"]. */
  targetRoles?: string[];
  jobTitle?: string | null;
  /** When the posting went up (ISO); unknown = no freshness adjustment. */
  postedAt?: string | null;
  now?: number;
}

const SENIORITY_WORDS = new Set(['senior', 'sr', 'junior', 'jr', 'lead', 'staff', 'principal', 'i', 'ii', 'iii', 'iv']);
// One role, written several ways. Onboarding's presets say "Fullstack Engineer" and "AI / ML Engineer"; postings say
// "Full Stack Developer" and "Machine Learning Engineer". Both sides are brought to one spelling before comparing.
const SPELLINGS: [RegExp, string][] = [
  [/\bfull[\s-]*stack\b/g, 'fullstack'],
  [/\bfront[\s-]*end\b/g, 'frontend'],
  [/\bback[\s-]*end\b/g, 'backend'],
  [/\bmachine[\s-]+learning\b/g, 'ml'],
  [/\bartificial[\s-]+intelligence\b/g, 'ai'],
  [/\bsite[\s-]+reliability(\s+engineer(ing)?)?\b/g, 'sre'],
  [/\bquality[\s-]+assurance\b/g, 'qa'],
  [/\b(developer|programmer|dev)\b/g, 'engineer'],
];
const titleTokens = (s: string) =>
  SPELLINGS.reduce((text, [from, to]) => text.replace(from, to), s.toLowerCase())
    .split(/[^a-z0-9+#]+/)
    .filter(Boolean);

/**
 * The ways one target role can appear in a title. "AI / ML Engineer" is an AI engineer or an ML engineer, so each
 * side of a slash (or "&") takes the words that follow the last one: ["ai engineer", "ml engineer"].
 */
function roleForms(role: string, levels: boolean): string[][] {
  const parts = role.split(/[/&]/).map((p) => titleTokens(p).filter((w) => levels || !SENIORITY_WORDS.has(w)));
  const tail = parts[parts.length - 1].slice(1);
  return parts.map((words, i) => (i < parts.length - 1 ? [...words, ...tail] : words)).filter((w) => w.length);
}

/**
 * A target role matches when every word of one of its forms appears in the job title. Seniority words are ignored,
 * unless `levels`: "Junior Developer" then asks for a junior.
 */
export function matchedRole(
  targetRoles: string[] | undefined,
  jobTitle: string | null | undefined,
  levels = false,
): string | null {
  if (!targetRoles?.length || !jobTitle) return null;
  const title = new Set(titleTokens(jobTitle));
  return targetRoles.find((role) => roleForms(role, levels).some((words) => words.every((w) => title.has(w)))) ?? null;
}

/** One of your places as a card names it, however it was typed: "bengaluru" is Bangalore, "india" India, "uk" UK. */
const placeName = (place: string) => {
  const name = canonicalCity(place);
  return name.length <= 3 && regionOf(name)
    ? name.toUpperCase()
    : name.replace(/(^|[\s-])\p{Ll}/gu, (c) => c.toUpperCase());
};

/** +5 in one of your cities, -10 remote you did not ask for, -25 elsewhere. */
function locationFit(input: MatchInput): { delta: number; note: string } {
  const fit = placeFit(input.userCities || [], input.jobLocation, input.jobWorkType);
  switch (fit.kind) {
    case 'any':
      return { delta: 0, note: '' };
    case 'city':
      return { delta: 5, note: 'In ' + placeName(fit.city) };
    case 'remote':
      return fit.wanted ? { delta: 3, note: 'Remote' } : { delta: -10, note: 'Remote (not in your cities)' };
    case 'elsewhere':
      return { delta: -25, note: 'Outside your cities' };
  }
}

/**
 * Early applicants get read: postings in their first 96 hours get a small lift, stale ones fade.
 * (TalentWorks: applying within 96h made an interview up to 8x more likely.)
 */
export function freshness(postedAt: string | null | undefined, now = Date.now()): { delta: number; note: string } {
  const posted = postedAt ? Date.parse(postedAt) : NaN;
  if (Number.isNaN(posted)) return { delta: 0, note: '' };
  const days = Math.max(0, Math.floor((now - posted) / 86_400_000));
  if (days <= 4) return { delta: 5, note: days === 0 ? 'Posted today' : 'Posted ' + days + 'd ago' };
  if (days > 90) return { delta: -10, note: 'Posted 90+ days ago' };
  if (days > 45) return { delta: -5, note: 'Posted 45+ days ago' };
  return { delta: 0, note: '' };
}

/** A role asking for clearly more experience than you have: the auto-vault and autopilot both leave it out. */
export function tooSeniorFor(jobExperience: string | null | undefined, years: number, title = ''): boolean {
  return (
    (jobExperience === '5+' && years < 4) ||
    (jobExperience === '3-5' && years < 3) ||
    (!jobExperience && seniorTitlePenalty(title, years) > 0) ||
    (leaderTitle(title) && years < 6)
  );
}

/**
 * A title that leads a team or a function: "Engineering Manager", "Head of Data", "Director of Engineering", "VP
 * Engineering", "CTO". Stored since 2026-12-24 for people with the years for it, and out for anyone under six,
 * whatever years the posting states. "Product Manager" and "Program Manager" lead no team and are not among them.
 */
export const leaderTitle = (title: string) =>
  /\b(?:director|head of|vp|vice president|chief|cto)\b|\b(?:engineering|software|development|data|analytics|ml|ai|platform|devops|infrastructure|cloud|security|qa|technology) manager\b/i.test(
    title,
  );

// Most postings state no years; the title still says who they want. Senior usually means 4+, staff and up 7+.
// "Engineer III", "Developer IV", "SDE L4" are senior levels too ("Software Engineer II" is the step after one year).
const SENIOR_TITLE = /\b(senior|sr\.?|lead)\b|\b(iii|iv)\b|\bl[4-9]\b|\blevel [4-9]\b/i;
const STAFF_TITLE = /\b(staff|principal|head of|director|architect|distinguished|fellow)\b/i;
const seniorTitlePenalty = (title: string, years: number) =>
  STAFF_TITLE.test(title) && years < 6 ? 40 : SENIOR_TITLE.test(title) && years < 3 ? 25 : 0;

// The other direction: an internship or entry-level role for someone years past it. Three years in, such a role is
// no longer the next step; at five it is not a job you would take.
const ENTRY_TITLE = /\b(intern|internship|trainee|apprentice|fresher|graduate|junior|jr\.?|entry[- ]level)\b/i;
const entryRolePenalty = (title: string, jobExperience: string | null, years: number) =>
  years >= 3 && (jobExperience === 'fresher' || jobExperience === '0-1' || ENTRY_TITLE.test(title))
    ? years >= 5
      ? 40
      : 25
    : 0;

export function computeMatchScore(input: MatchInput): MatchResult {
  const userSkills = new Set(input.userSkills.map(normalizeSkill));
  const jobSkills = [...new Set(input.jobSkills.map(normalizeSkill))];

  const matchingSkills = jobSkills.filter((s) => userSkills.has(s));
  const missingSkills = jobSkills.filter((s) => !userSkills.has(s));

  // Without skills on both sides there is nothing to compare, so rank on semantics alone.
  // (A fixed "neutral" skill score used to lift non-tech jobs, which list no tech skills, above real matches.)
  const role = matchedRole(input.targetRoles, input.jobTitle);
  const keywords = input.vectorSimilarity === null;
  // ponytail: two fixed values for "your role is in the title" and "it is not"; weigh the JD's words if keyword scores
  // turn out too coarse.
  const vectorScore = input.vectorSimilarity === null ? (role ? 65 : 25) : vectorToScore(input.vectorSimilarity);
  const comparable = jobSkills.length > 0 && userSkills.size > 0;
  // Skills count fully from three listed: "1 of 1" is thin evidence, and it put a finance analyst at 89%.
  const skillWeight = (0.4 * Math.min(jobSkills.length, 3)) / 3;
  let score = comparable
    ? vectorScore * (1 - skillWeight) + (matchingSkills.length / jobSkills.length) * 100 * skillWeight
    : vectorScore;

  if (role) score += 10;

  // Seniority fit. The penalty comes off after the bonuses are capped at 100: a strong match with every bonus used
  // to sit at 121 before the cap, so "Senior Full-Stack Engineer" stayed at 100% for someone with one year.
  const years = input.userIsFresher ? 0 : input.userExperienceYears;
  let seniorityNote = '';
  let penalty = 0;
  const titlePenalty = input.jobExperience ? 0 : seniorTitlePenalty(input.jobTitle || '', years);
  const entryPenalty = entryRolePenalty(input.jobTitle || '', input.jobExperience, years);
  if (entryPenalty) {
    penalty = entryPenalty;
    seniorityNote = 'Entry-level role';
  } else if (input.jobExperience === '5+' && years < 4) {
    penalty = 40;
    seniorityNote = 'Senior role (5+ yrs)';
  } else if (input.jobExperience === '3-5' && years < 3) {
    penalty = years < 2 ? 25 : 10;
    seniorityNote = 'Asks for 3+ yrs';
  } else if ((input.jobExperience === 'fresher' || input.jobExperience === '0-1') && years <= 2) {
    score += 5;
    seniorityNote = 'Entry-level friendly';
  } else if (titlePenalty) {
    penalty = titlePenalty;
    seniorityNote = titlePenalty >= 40 ? 'Staff-level title' : 'Senior title';
  } else if (years >= 6 && input.jobExperience === '1-3') {
    // Six years in and more, a role written for someone two years in is a step back: it lists under your level.
    penalty = 15;
    seniorityNote = 'Asks for 1–3 yrs';
  } else if (
    years >= 5 &&
    (input.jobExperience === '5+' || SENIOR_TITLE.test(input.jobTitle || '') || STAFF_TITLE.test(input.jobTitle || ''))
  ) {
    // The other half: with five years and more, senior roles are the ones written for you, so they list first.
    score += 6;
    seniorityNote = 'At your level';
  }

  // You asked for startups first: a small lift for startups and growth companies over large corporations.
  const stage = input.companyCategory === 'Startup' ? 6 : input.companyCategory === 'Growth' ? 3 : 0;
  score += stage;

  const loc = locationFit(input);
  score += loc.delta;

  const fresh = freshness(input.postedAt, input.now);
  score += fresh.delta;

  const finalScore = Math.round(Math.max(0, Math.min(100, score) - penalty));

  const section: MatchResult['section'] = input.isDreamCompany
    ? 'dream'
    : input.companyCategory === 'Startup'
      ? 'startup'
      : 'recommended';

  const parts: string[] = [];
  if (role) parts.push('Title matches ' + role);
  if (comparable) parts.push('Matches ' + matchingSkills.length + '/' + jobSkills.length + ' listed skills');
  if (missingSkills.length > 0 && missingSkills.length <= 4) parts.push('Missing: ' + missingSkills.join(', '));
  if (keywords) parts.push('Matched by keywords');
  else if (vectorScore >= 70) parts.push('Strong resume-JD alignment');
  else if (vectorScore >= 45) parts.push('Good resume-JD alignment');
  else parts.push('Weak resume-JD alignment');
  if (seniorityNote) parts.push(seniorityNote);
  if (stage === 6) parts.push('Startup');
  if (loc.note) parts.push(loc.note);
  if (fresh.note) parts.push(fresh.note);

  return {
    score: finalScore,
    reasoning: parts.join('. '),
    matchingSkills,
    missingSkills,
    section,
    tooSenior: tooSeniorFor(input.jobExperience, years, input.jobTitle || ''),
  };
}
