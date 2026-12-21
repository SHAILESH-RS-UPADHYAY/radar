// AI companies (data/ai-companies.json, built and checked by scripts/ai-companies.mjs). With the ai_feeds flag on,
// their boards are added to the companies RADAR reads, read first on every run, and their jobs are tagged in
// Discovery, where they have a lane and an "AI first" order.
import list from '../../../data/ai-companies.json';
import type { CompanySeed } from './companies';
import { companyKey } from '@/lib/vault/filters';

export interface AiCompany {
  name: string;
  ats: 'ashby' | 'greenhouse' | 'lever';
  slug: string;
  careers_url: string;
  hq: string;
  source: string;
}
export const AI_COMPANIES = list as AiCompany[];

const BOARDS = new Set(AI_COMPANIES.map((c) => c.ats + ':' + c.slug.toLowerCase()));
// Names without a trailing "AI", "Inc" or "Labs", so "Cohere Inc" on a board's job matches "Cohere".
const bare = (name: string) =>
  companyKey(name)
    .replace(/[.,]/g, '')
    .replace(/\s+(ai|inc|labs?|lab|technologies|ltd|llc)$/g, '')
    .trim();
const NAMES = new Set(AI_COMPANIES.map((c) => bare(c.name)));

/** Whether a job is at a company on the list: by its board, or by the employer a job board names. */
export function isAiCompany(c: { provider?: string | null; identifier?: string | null; name?: string | null }) {
  if (c.provider && c.identifier && BOARDS.has(c.provider + ':' + c.identifier.toLowerCase())) return true;
  return !!c.name && NAMES.has(bare(c.name));
}

// Titles that only AI teams use, from the batch 08 brief: member of technical staff, founding, research, applied
// scientist, LLM, agentic, solutions, forward deployed.
const AI_ROLE =
  /\b(member of (the )?technical staff|mts|founding (ai |ml |software )?engineer|research (engineer|scientist)|applied (ai|ml)? ?scientist|applied ai|llms?|agentic|ai agents?|genai|gen ai|generative ai|forward[- ]deployed|solutions engineer|machine learning|ml engineer|ai engineer|nlp)\b/i;
export const isAiRole = (title: string) => AI_ROLE.test(title);

/** The list as company seeds, for the boards RADAR does not read yet. */
export const aiSeeds = (): CompanySeed[] =>
  AI_COMPANIES.map((c) => ({
    name: c.name,
    careers_url: c.careers_url,
    ats_provider: c.ats,
    ats_identifier: c.slug,
    category: 'Startup',
    country: c.hq === 'India' ? 'India' : 'Global',
    city: 'Remote',
    logo_url: null,
  }));
