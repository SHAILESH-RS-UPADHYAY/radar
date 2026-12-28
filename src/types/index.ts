// ============================
// RADAR — Domain types shared by the pages, the API and the pipeline
// ============================

export type AtsProvider =
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'workable'
  | 'smartrecruiters'
  | 'recruitee'
  | 'personio'
  | 'breezy'
  | 'teamtailor'
  | 'workday'
  | 'amazon'
  | 'eightfold'
  | 'rippling'
  | 'bamboohr'
  | 'micro1'
  | 'keka'
  | 'darwinbox';
/** Sources that list many employers each; the real employer is stored on the job. */
export const BOARD_PROVIDERS = [
  'hackernews',
  'remotive',
  'remoteok',
  'arbeitnow',
  'himalayas',
  'jobicy',
  'fourdayweek',
  'jooble',
  'weworkremotely',
  'workingnomads',
  'hasjob',
  'workablejobs',
  'indeed_email',
  'linkedin_email',
  'wttj_email',
  'opentrain_email',
  'iimjobs_email',
  'shine_email',
  'naukri_email',
  'wellfound_email',
  'instahyre_email',
  'trueup_email',
  'startupmap_email',
  'jsearch',
  'googlejobs',
] as const;
export type BoardProvider = (typeof BOARD_PROVIDERS)[number];

/** Boards read from your own job-alert emails (through the read-only Gmail link). */
export const ALERT_PROVIDERS = [
  'indeed_email',
  'linkedin_email',
  'wttj_email',
  'opentrain_email',
  'iimjobs_email',
  'shine_email',
  'naukri_email',
  'wellfound_email',
  'instahyre_email',
  'trueup_email',
  'startupmap_email',
] as const satisfies readonly BoardProvider[];
export type AlertProvider = (typeof ALERT_PROVIDERS)[number];

/**
 * Roles per company: your applications plus what RADAR holds for you there. At two, a company's other roles leave
 * the Vault and Discovery, so one employer (ElevenLabs, Amazon) never floods your lists or gets a third application.
 */
export const PER_COMPANY = 2;

/** An application still in play counts toward PER_COMPANY; a rejected or withdrawn one frees its slot. */
export const isOpenApplication = (stage: string | null | undefined) => stage !== 'rejected' && stage !== 'withdrawn';
export type Provider = AtsProvider | BoardProvider | 'custom';

export type CompanyCategory = 'MNC' | 'Growth' | 'Startup' | 'Board';
export type WorkType = 'remote' | 'hybrid' | 'in-office';
export type ExperienceLevel = 'fresher' | '0-1' | '1-3' | '3-5' | '5+';
export type MatchStatus = 'new' | 'saved' | 'applied' | 'dismissed';

/** Where an application stands (C2 · OPS). Only matches with status 'applied' have one. */
export const STAGES = ['applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
export type Stage = (typeof STAGES)[number];

/** GET /api/settings (and POST /api/settings/resume): the editable profile, without resume text or vectors. */
export interface SettingsProfile {
  /** Discovery hides new matches posted longer ago than this; null until migration 031. */
  posting_max_age_days?: number | null;
  /** Jobs that ask for more years than this are hidden; null: any. */
  max_exp_years?: number | null;
  /** The maximum can be changed (false until migration 046). */
  max_exp_ready?: boolean;
  full_name: string | null;
  /** The country you live in, as you chose it ("Germany"). */
  country: string | null;
  location: string | null;
  is_fresher: boolean;
  experience_years: number;
  skills: string[];
  target_roles: string[];
  has_resume: boolean;
  /** Skills found in the resume; used for matching until the user confirms their own. */
  resume_skills: string[];
  /** Rule checks on the resume (numbers, openers, contact, sections); null without a resume. */
  resume_audit: ResumeAudit | null;
  vault_min_score: number;
  auto_vault: boolean;
  /** Auto-OVERCLOCK (migration 007); null until that migration has run. */
  auto_overclock: boolean | null;
  overclock_daily_cap: number;
  last_matched_at: string | null;
  /** Links and built projects (migration 008); null until that migration has run. */
  portfolio: Portfolio | null;
  /** What application forms ask (migration 009); null until that migration has run. */
  application_kit: ApplicationKit | null;
}

export interface ResumeAudit {
  /** 0–100: the weight of the checks passed. */
  score: number;
  checks: { ok: boolean; label: string; detail: string }[];
}

/** Answers application forms ask for again and again, saved once. Every value is plain text; '' = not set. */
export interface ApplicationKit {
  phone: string;
  current_company: string;
  current_title: string;
  notice_period: string;
  current_ctc: string;
  expected_ctc: string;
  /** Yearly pay asked for on jobs paid in euros or dollars, as a plain figure ("35000"). */
  expected_eur: string;
  expected_usd: string;
  currency: string;
  work_authorization: string;
  needs_sponsorship: '' | 'yes' | 'no';
  willing_to_relocate: '' | 'yes' | 'no';
  /** Standing answers for every wording of the question: any shift, remote work, AI processing of the application. */
  flexible_shifts: '' | 'yes' | 'no';
  remote_ok: '' | 'yes' | 'no';
  ai_consent: '' | 'yes' | 'no';
  gender: string;
  pronouns: string;
  veteran_status: string;
  disability_status: string;
  /** Facts and phrasing in the candidate's own words, for AI-drafted answers. */
  voice_notes: string;
  /** What drives you and the tools you built for yourself: "Message to the hiring team" boxes get a short note from it. */
  my_story: string;
  /** Your own cover letter, sent to every form that asks for one ("Dear Hiring Team" names the company). '' = RADAR writes one per job. */
  cover_letter: string;
  /** Comma-separated phrases that rule a job out ("crypto, night shift"). */
  deal_breakers: string;
  /** Comma-separated languages you work in; a posting demanding another is ruled out. Empty = gate off. */
  languages: string;
  /** One employer under two names, "Wexler = Spur; Acme = Acme Labs": a role sent to one is never new under the other. */
  same_employers: string;
  /** When your degree began and ended, as "2022-08". Fills every form's education dates. */
  education_start: string;
  education_end: string;
  /** Answers you taught RADAR from a form ("What is your current salary?" → "12 LPA"), by question. */
  learned?: Record<string, string>;
}

export interface PortfolioProject {
  name: string;
  url: string;
  /** One line: what you built or did there. */
  note: string;
}

export interface Portfolio {
  portfolio: string;
  github: string;
  linkedin: string;
  website: string;
  projects: PortfolioProject[];
}
