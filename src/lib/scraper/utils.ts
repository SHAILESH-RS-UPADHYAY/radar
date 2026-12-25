// ============================
// RADAR — Scraper helpers shared by every adapter
// ============================

import type { ExperienceLevel, WorkType } from '@/types';
import { bucketOf, requiredYears } from '@/lib/experience';

export interface ScrapedJob {
  external_id: string;
  title: string;
  description: string;
  location: string;
  apply_url: string;
  department: string | null;
  work_type: WorkType | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  /** What the posting's figure was per: 'month' figures are stored ×12 already, 'hour' ones as they are. */
  salary_period?: SalaryPeriod | null;
  experience_required: ExperienceLevel | null;
  skills: string[];
  posted_at: string | null;
  /** Real employer when the source is a job board (HN, Remotive, ...). Null for company ATS boards. */
  employer: string | null;
  /** When the posting ends, where the source says so. A job past it is closed (closeExpired). */
  expires_at?: string | null;
}

const USER_AGENT = 'Mozilla/5.0 (compatible; RADAR-JobBot/1.0; personal job search)';

/** A JSON answer, with retries. `via` makes the request: publicFetch for a host that came from someone else's page. */
export async function fetchJson<T = unknown>(
  url: string,
  init: RequestInit & {
    timeoutMs?: number;
    retries?: number;
    via?: (url: string, init: RequestInit) => Promise<Response>;
  } = {},
): Promise<T> {
  const { timeoutMs = 20000, retries = 2, via = fetch, ...rest } = init;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await via(url, {
        ...rest,
        headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...(rest.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
      // 4xx other than rate limiting will not get better on retry
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw Object.assign(new Error('HTTP ' + res.status + ' from ' + url), { fatal: true });
      }
      if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + url);
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if ((err as { fatal?: boolean }).fatal || attempt === retries) break;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}

/** The text of <name>…</name> inside an XML block (CDATA unwrapped, entities decoded), or ''. */
export function xmlTag(block: string, name: string): string {
  const m = block.match(new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>'));
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : '';
}

/**
 * One job across sources: employer + title, lower-cased, punctuation and company suffixes dropped.
 * "Acme, Inc." + "Senior Engineer (Remote)" and "ACME" + "Senior Engineer - Remote" give the same key.
 */
export function jobKey(employer: string, title: string): string {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\b(inc|llc|ltd|limited|gmbh|pvt|private|corp|corporation|co)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return companyKey(employer) + '|' + norm(title);
}

/**
 * One company however it is written: "Mistral.Ai", "Mistral AI" and "Mistral" are one, "Baseten Labs" is Baseten,
 * "TonicAI" is Tonic. Applications recorded under two spellings let RADAR apply to one role twice (Dec 2026).
 */
export function companyKey(name: string): string {
  const plain = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const key = plain
    .replace(
      /\b(inc|llc|ltd|limited|gmbh|pvt|private|corp|corporation|co|company|technologies|technology|labs|hq|ai|io|the)\b/g,
      ' ',
    )
    .replace(/\s+/g, '')
    .replace(/(...)ai$/, '$1');
  return key || plain.replace(/\s+/g, '');
}

export async function fetchText(url: string, timeoutMs = 20000): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + url);
  return res.text();
}

/** Run `fn` over `items` with at most `limit` in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
  bull: '•',
  middot: '·',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/**
 * HTML (possibly entity-escaped, as Greenhouse returns it) → readable text that keeps its shape:
 * headings and paragraphs are blocks separated by a blank line, list items are "• " lines.
 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  // Greenhouse double-encodes: "&lt;p&gt;" → "<p>" first, then strip tags, then decode what is left.
  const unescaped = /&lt;\/?[a-z]/i.test(html) ? decodeEntities(html) : html;
  return decodeEntities(
    unescaped
      .replace(/<(script|style)\b[\s\S]*?(?:<\/\1>|$)/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li\b[^<>]*>/gi, '\n• ')
      .replace(/<\/?(p|div|section|article|h[1-6]|ul|ol|table|tr|blockquote)\b[^<>]*>/gi, '\n\n')
      // Inline tags (<strong>, <a>, <span>…) end without a space: "<b>Go</b>lang" is one word.
      .replace(/<[^<>]+>/g, ''),
  )
    .replace(/ /g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/^•\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function inferWorkType(text: string): WorkType | null {
  const lower = text.toLowerCase();
  if (lower.includes('hybrid')) return 'hybrid';
  if (lower.includes('remote')) return 'remote';
  if (
    lower.includes('on-site') ||
    lower.includes('onsite') ||
    lower.includes('in office') ||
    lower.includes('in-office')
  )
    return 'in-office';
  return null;
}

/** The bucket stored with a job (the EXP chip): its years, read the one shared way (src/lib/experience.ts). */
export const inferExperience = (title: string, description = ''): ExperienceLevel | null =>
  bucketOf(requiredYears(title, description));

// Canonical skill → spellings that mean the same thing. Matching uses word boundaries,
// so "go" does not match "google" and "java" does not match "javascript".
export const SKILL_ALIASES: Record<string, string[]> = {
  python: ['python'],
  javascript: ['javascript', 'js', 'es6'],
  typescript: ['typescript', 'ts'],
  react: ['react', 'react.js', 'reactjs'],
  'next.js': ['next.js', 'nextjs'],
  'node.js': ['node.js', 'nodejs', 'node'],
  vue: ['vue', 'vue.js', 'vuejs'],
  angular: ['angular'],
  java: ['java'],
  kotlin: ['kotlin'],
  swift: ['swift'],
  'c++': ['c++', 'cpp'],
  'c#': ['c#', '.net', 'dotnet'],
  go: ['golang', 'go'],
  rust: ['rust'],
  ruby: ['ruby', 'rails', 'ruby on rails'],
  php: ['php', 'laravel'],
  scala: ['scala'],
  sql: ['sql'],
  postgresql: ['postgresql', 'postgres'],
  mysql: ['mysql'],
  mongodb: ['mongodb', 'mongo'],
  redis: ['redis'],
  kafka: ['kafka'],
  elasticsearch: ['elasticsearch', 'opensearch'],
  aws: ['aws', 'amazon web services'],
  gcp: ['gcp', 'google cloud'],
  azure: ['azure'],
  docker: ['docker'],
  kubernetes: ['kubernetes', 'k8s'],
  terraform: ['terraform'],
  linux: ['linux'],
  'machine learning': ['machine learning', 'ml'],
  'deep learning': ['deep learning'],
  llm: ['llm', 'llms', 'large language model', 'large language models', 'genai', 'generative ai'],
  rag: ['rag', 'retrieval augmented generation', 'retrieval-augmented generation'],
  langchain: ['langchain'],
  langgraph: ['langgraph'],
  llamaindex: ['llamaindex', 'llama index', 'llama-index'],
  openai: ['openai', 'gpt-4', 'gpt-4o'],
  'ai agents': ['ai agents', 'ai agent', 'agentic', 'multi-agent', 'llm agents'],
  'prompt engineering': ['prompt engineering'],
  'fine-tuning': ['fine-tuning', 'fine tuning', 'finetuning', 'lora', 'peft', 'rlhf'],
  'vector database': [
    'vector database',
    'vector databases',
    'vector db',
    'vector store',
    'pinecone',
    'weaviate',
    'qdrant',
    'milvus',
    'chromadb',
    'faiss',
    'pgvector',
  ],
  'hugging face': ['hugging face', 'huggingface', 'transformers'],
  mlops: ['mlops', 'mlflow', 'kubeflow'],
  'scikit-learn': ['scikit-learn', 'sklearn'],
  nlp: ['nlp', 'natural language processing'],
  'computer vision': ['computer vision'],
  pytorch: ['pytorch'],
  tensorflow: ['tensorflow'],
  pandas: ['pandas'],
  numpy: ['numpy'],
  spark: ['spark', 'pyspark'],
  airflow: ['airflow'],
  git: ['git'],
  'ci/cd': ['ci/cd', 'continuous integration'],
  'rest api': ['rest api', 'rest apis', 'restful'],
  graphql: ['graphql'],
  microservices: ['microservices', 'microservice'],
  'system design': ['system design', 'distributed systems'],
  fastapi: ['fastapi'],
  django: ['django'],
  flask: ['flask'],
  spring: ['spring', 'spring boot'],
  html: ['html'],
  css: ['css'],
  tailwind: ['tailwind', 'tailwindcss'],
  figma: ['figma'],
  'data structures': ['data structures', 'dsa'],
  algorithms: ['algorithms'],
  android: ['android'],
  ios: ['ios'],
  'react native': ['react native'],
  flutter: ['flutter'],
  // Beyond engineering: named tools and methods only (plain words like "sales" or "design" match every JD).
  excel: ['excel', 'ms excel', 'microsoft excel'],
  'google sheets': ['google sheets'],
  powerpoint: ['powerpoint'],
  'power bi': ['power bi', 'powerbi'],
  tableau: ['tableau'],
  'google analytics': ['google analytics', 'ga4'],
  seo: ['seo', 'search engine optimization'],
  sem: ['sem', 'google ads', 'ppc'],
  'meta ads': ['meta ads', 'facebook ads'],
  'email marketing': ['email marketing', 'mailchimp'],
  'content writing': ['content writing', 'copywriting'],
  'social media': ['social media marketing', 'social media management'],
  canva: ['canva'],
  photoshop: ['photoshop'],
  illustrator: ['adobe illustrator'],
  'after effects': ['after effects'],
  'premiere pro': ['premiere pro'],
  'ux research': ['ux research', 'user research', 'usability testing'],
  wireframing: ['wireframing', 'wireframes'],
  prototyping: ['prototyping'],
  salesforce: ['salesforce'],
  hubspot: ['hubspot'],
  crm: ['crm'],
  'lead generation': ['lead generation', 'cold calling', 'cold outreach'],
  zendesk: ['zendesk', 'freshdesk'],
  tally: ['tally', 'tally erp'],
  quickbooks: ['quickbooks'],
  sap: ['sap'],
  gst: ['gst'],
  'financial modelling': ['financial modelling', 'financial modeling'],
  accounting: ['accounting', 'bookkeeping'],
  payroll: ['payroll'],
  recruitment: ['talent acquisition', 'sourcing candidates'],
  jira: ['jira'],
  agile: ['agile', 'scrum'],
  'product roadmap': ['product roadmap', 'roadmapping'],
  'a/b testing': ['a/b testing', 'ab testing'],
  'supply chain': ['supply chain', 'logistics'],
  autocad: ['autocad'],
  solidworks: ['solidworks'],
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SKILL_PATTERNS = Object.entries(SKILL_ALIASES).map(
  ([canonical, aliases]) =>
    // "-to-" / " to market" keep "Go-to-market" (sales JDs) from reading as the Go language, and "-get" and "-live"
    // keep a "Go-getter" and a "Go-Live" out (an underground cable engineer's JD named Go that way, 2026-12-23).
    [
      canonical,
      canonical === 'go'
        ? // The language is written "Go" or "golang"; lowercase "go" is the English verb ("needs to go next").
          /(^|[^A-Za-z0-9+#.])([Gg]olang|GoLang|GOLANG|Go)(?![A-Za-z0-9+#]|-(?:to-|get|[Ll]ive)| to market| (?:to|beyond|live|further|ahead|back|out|get)\b)/
        : new RegExp('(^|[^a-z0-9+#.])(' + aliases.map(escapeRe).join('|') + ')(?![a-z0-9+#]|-to-| to market)', 'i'),
    ] as const,
);

/** Every place the text names a skill, with the words it uses there ("agentic" names ai agents). */
export function skillMentions(text: string): { skill: string; said: string }[] {
  if (!text) return [];
  return SKILL_PATTERNS.flatMap(([skill, re]) =>
    [...text.matchAll(new RegExp(re.source, re.flags + 'g'))].map((m) => ({ skill, said: m[2] })),
  );
}

export function extractSkills(text: string): string[] {
  if (!text) return [];
  return SKILL_PATTERNS.filter(([, re]) => re.test(text)).map(([canonical]) => canonical);
}

/** Map any user-typed skill onto its canonical name so "ReactJS" and "react" compare equal. */
export function normalizeSkill(skill: string): string {
  const lower = skill.trim().toLowerCase();
  for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
    if (canonical === lower || aliases.includes(lower)) return canonical;
  }
  return lower;
}

export function parseSalaryNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null;
  const text = String(value).toLowerCase().replace(/,/g, '');
  const m = text.match(/(\d+(?:\.\d+)?)\s*(k|m|lpa|lakh)?/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (m[2] === 'k') n *= 1000;
  if (m[2] === 'm') n *= 1_000_000;
  if (m[2] === 'lpa' || m[2] === 'lakh') n *= 100_000;
  return Math.round(n);
}

export type SalaryPeriod = 'year' | 'month' | 'hour';

/** The period the words beside a figure name ("a month", "/hr", "LPA"), or null when they name none. Pure. */
export function salaryPeriod(text: string): SalaryPeriod | null {
  if (/\/\s*h(?:ou)?r\b|\b(?:per|an|a) hour\b|\bhourly\b/i.test(text)) return 'hour';
  if (/\/\s*mo(?:nth)?\b|\b(?:per|a) month\b|\bmonthly\b|\bp\.?\s?m\.?$/i.test(text)) return 'month';
  if (
    /\blpa\b|\blakhs? per annum\b|\bper annum\b|\b(?:per|a) year\b|\/\s*y(?:ea)?r\b|\bannual(?:ly)?\b|\byearly\b/i.test(
      text,
    )
  )
    return 'year';
  return null;
}

/**
 * "$120K – $150K" / "₹30,000 - ₹60,000 a month" → { min, max, currency, period }. The one place pay becomes a year's:
 * a monthly figure is multiplied by 12 here and nowhere else; an hourly one is kept as it is (see salaryPeriod).
 */
export function parseSalaryRange(
  text: string | null | undefined,
  /** Where the period is read: the figure and the words right after it, when `text` is the figure alone. */
  periodText: string = text || '',
): {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: SalaryPeriod | null;
} {
  if (!text) return { min: null, max: null, currency: null, period: null };
  const period = salaryPeriod(periodText);
  const yearly = (n: number | null) => (n !== null && period === 'month' ? n * 12 : n);
  const currency = /₹|inr|lpa|lakh/i.test(text)
    ? 'INR'
    : /€|eur/i.test(text)
      ? 'EUR'
      : /£|gbp/i.test(text)
        ? 'GBP'
        : /\$|usd/i.test(text)
          ? 'USD'
          : null;
  // "12-18 LPA", "$120-150k": a unit written once after a range belongs to its first figure too (only inside the range).
  const ranged = text
    .replace(/,/g, '')
    .replace(/(\d+(?:\.\d+)?)(\s*(?:-|–|to)\s*[₹$€£]?\s*)(\d+(?:\.\d+)?)\s*(k|m|lpa|lakhs?)\b/gi, '$1$4$2$3$4');
  const nums = ranged.match(/\d+(?:\.\d+)?\s*(?:k|m|lpa|lakh)?/gi) || [];
  const values = nums.map(parseSalaryNumber).filter((n): n is number => n !== null && n > 0);
  return { min: yearly(values[0] ?? null), max: yearly(values[1] ?? null), currency, period };
}

/** A pay figure in running text: a currency sign and a number or a range ("₹30,000 - ₹60,000"). */
export const SALARY =
  /(?:₹|rs\.?|inr|\$|£|€)\s*[\d,.]+\s*[kml]?(?:\s*(?:-|–|to)\s*(?:₹|rs\.?|inr|\$|£|€)?\s*[\d,.]+\s*[kml]?)?|\b\d+(?:\.\d+)?(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?\s*(?:lpa|lakhs?)\b/i;

/**
 * The pay a card or a JD states: the first figure in it, read with the words right after it for the period, so a
 * number or a word elsewhere ("2 days ago", "monthly offsites") never changes it. Pure.
 */
export function salaryIn(text: string | null | undefined) {
  const said = text ? SALARY.exec(text) : null;
  if (!said || !text) return parseSalaryRange(null);
  return parseSalaryRange(said[0], said[0] + text.slice(said.index + said[0].length, said.index + said[0].length + 15));
}

export function toIso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const d =
    typeof value === 'number'
      ? new Date(value < 1e12 ? value * 1000 : value)
      : new Date(String(value).replace(' UTC', 'Z').replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Titles we care about. Keeps non-tech roles (sales, legal, ...) out of the DB and out of the
// embedding budget. Override with RADAR_TITLE_KEYWORDS="engineer,developer,..." if your target changes.
const DEFAULT_TITLE_KEYWORDS = [
  'engineer',
  'developer',
  'software',
  'sde',
  'swe',
  'programmer',
  'frontend',
  'front-end',
  'backend',
  'back-end',
  'full stack',
  'fullstack',
  'full-stack',
  'devops',
  'sre',
  'site reliability',
  'platform engineer',
  'data',
  'machine learning',
  'ml',
  'ai',
  'scientist',
  'analyst',
  'architect',
  'mobile',
  'android',
  'ios',
  'web',
  'cloud',
  'infrastructure',
  'security engineer',
  'qa',
  'test engineer',
  'sdet',
  // AI teams' own titles. "Member of Technical Staff" has none of the words above, so OpenAI's and Anthropic's
  // engineering roles were dropped before they were stored (found 2026-12-21).
  'member of technical staff',
  'technical staff',
  'mts',
  'researcher',
  'llm',
  'agentic',
  'genai',
  'forward deployed',
];

/** Keywords used where a source needs a search (Workday, Amazon, Jooble). */
export function searchTerms(): string[] {
  return splitEnvList(process.env.RADAR_SEARCH_TERMS || 'software engineer,developer,data');
}

/** Comma- or pipe-separated env value → trimmed list (pipes when the values themselves contain commas). */
export function splitEnvList(value: string, separator: ',' | '|' = ','): string[] {
  return value
    .split(separator)
    .map((s) => s.trim())
    .filter(Boolean);
}

function titleKeywords(): string[] {
  const env = process.env.RADAR_TITLE_KEYWORDS;
  if (env?.trim())
    return env
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
  return DEFAULT_TITLE_KEYWORDS;
}

// A tech keyword alone lets in "Account Executive, AI" or "Senior Manager, Data Science". Checked on the live
// data (2026-09-30): these words drop 209 of 1,462 open jobs and none of the jobs applied to.
const DEFAULT_TITLE_EXCLUDE = [
  'manager',
  'account executive',
  'sales',
  'marketing',
  'recruiter',
  'recruiting',
  'talent',
  'counsel',
  'legal',
  'business development',
  'customer success',
  'director',
  'vice president',
  'vp',
  'head of',
  'chief',
  'executive assistant',
  'partnerships',
];

const hasWord = (lower: string, words: string[]) =>
  words.some((k) => new RegExp('[^a-z]' + escapeRe(k) + '[^a-z]').test(lower));

// "Engineer" and "analyst" alone let in the engineers of plants, buildings and machines and the analysts of a
// finance team: 36 of the 389 jobs of the first Jobs by Workable read were theirs ("Underground Cable Engineer",
// "Duty Engineer" at a hotel). A title that names one of these fields needs a word of software's own beside it:
// "Machine Learning Scientist, Structural Biology" stays, "Structural Engineer" goes. A field that software teams
// work for as well ("Solutions Architect - Manufacturing", "Analytics Engineer, Finance") is listed with its role.
// Checked on 2,982 real titles of 2026-12-23 (606 company boards and Jobs by Workable): 55 dropped, among them no
// software, data or AI role.
const OTHER_FIELDS = [
  'mechanical',
  'electrical',
  'civil',
  'structural',
  'chemical',
  'facade',
  'façade',
  'piping',
  'pipe stress',
  'hvac',
  'mep',
  'elv',
  'plumbing',
  'cable',
  'turbine',
  'homologation',
  'welding',
  'geotechnical',
  'petroleum',
  'drilling',
  'marine',
  'commissioning',
  'costing',
  'kyc',
  'field service',
  'duty engineer',
  'site engineer',
  'procurement engineer',
  'logistics engineer',
  'manufacturing engineer',
  'maintenance engineer',
  'financial analyst',
  'finance analyst',
  'accounting analyst',
  'tax analyst',
  'logistics analyst',
  'supply chain analyst',
];
/** The title keywords every trade uses: with one of these alone, a title can belong to another field. */
const ANY_FIELD = ['engineer', 'analyst', 'scientist', 'architect'];
const anyOf = (words: string[]) => new RegExp('[^a-z](?:' + words.map(escapeRe).join('|') + ')[^a-z]');
const OTHER_FIELD = anyOf(OTHER_FIELDS);
// Code written for a machine names the machine's field: "Firmware Engineer, Electrical Systems". These two words say
// software beside it. They are no keywords of their own: "Embedded Sales Lead" stays out.
const SOFTWARE_SIDE = ['firmware', 'embedded'];
const SOFTWARE_WORD = anyOf([...DEFAULT_TITLE_KEYWORDS.filter((k) => !ANY_FIELD.includes(k)), ...SOFTWARE_SIDE]);

// RADAR_TITLE_FILTER=all opens the feed to every profession (design, marketing, sales, finance, HR, ops) and only
// keeps leadership titles out. Off by default: it multiplies the stored jobs, so the database needs room first.
const LEADERSHIP_TITLES = ['director', 'vice president', 'vp', 'head of', 'chief', 'president', 'partner'];

// The people who lead software teams, and product and program managers: what someone eight or nine years in looks
// for. They were all left out by "manager", "director" and "head of" until 2026-12-24, so such a profile found
// little. Whoever has fewer years does not see them (leaderTitle in ai/matcher). A title that also names one of the
// other trades in the exclude list ("Sales Engineering Manager") stays out.
const TEAM =
  '(?:software|engineering|data science|data engineering|data platform|analytics|machine learning|ml|ai|platform|devops|sre|infrastructure|cloud|security|qa|quality|technology|development|mobile|frontend|backend|web)';
const LEADER = '(?:manager|director|head|vp|vice president|lead)';
const TEAM_LEADER = new RegExp(
  `[^a-z](?:${TEAM} ${LEADER}|${LEADER},? (?:of |- )?${TEAM}|(?:technical )?(?:product|program) manager|cto|chief technology officer)[^a-z]`,
);
const OTHER_TRADES = DEFAULT_TITLE_EXCLUDE.filter(
  (w) => !['manager', 'director', 'vice president', 'vp', 'head of', 'chief'].includes(w),
);
const leadsSoftware = (lower: string) => TEAM_LEADER.test(lower) && !hasWord(lower, OTHER_TRADES);

// Onboarding offers roles outside software, and until 2026-12-25 none of their jobs was stored. Each such role has
// its title words here. They count only while some account has chosen the role (setWantedRoles, at the start of a
// scrape), so the stored jobs grow with the people who want them and not before.
const ROLE_TITLES: Record<string, string[]> = {
  'ui / ux designer': ['designer', 'ux', 'ui'],
  'product designer': ['designer'],
  'graphic designer': ['designer', 'illustrator'],
  marketing: ['marketing', 'seo', 'brand', 'growth'],
  'content writer': ['writer', 'copywriter', 'content', 'editor'],
  sales: ['sales', 'account executive', 'business development', 'bdr', 'sdr'],
  'customer success': ['customer success', 'customer support', 'customer experience', 'account manager'],
  'finance & accounts': ['finance', 'accountant', 'accounting', 'financial analyst', 'controller', 'bookkeeper'],
  'hr & recruiting': ['recruiter', 'recruiting', 'talent', 'hr', 'human resources', 'people'],
  operations: ['operations', 'ops'],
};
let wantedWords: string[] = [];
/** The roles accounts chose (user_profiles.current_role, comma lists). Sets which titles outside software are kept. */
export function setWantedRoles(roles: (string | null | undefined)[]): string[] {
  const chosen = new Set(roles.flatMap((r) => String(r || '').split(',')).map((r) => r.trim().toLowerCase()));
  wantedWords = [
    ...new Set(
      Object.keys(ROLE_TITLES)
        .filter((r) => chosen.has(r))
        .flatMap((r) => ROLE_TITLES[r]),
    ),
  ];
  return wantedWords;
}

export function isRelevantTitle(title: string): boolean {
  if (process.env.RADAR_TITLE_FILTER === 'off') return true;
  const lower = ' ' + title.toLowerCase() + ' ';
  if (process.env.RADAR_TITLE_FILTER === 'all') return !hasWord(lower, LEADERSHIP_TITLES);
  if (!process.env.RADAR_TITLE_KEYWORDS?.trim() && !process.env.RADAR_TITLE_EXCLUDE?.trim() && leadsSoftware(lower))
    return true;
  if (wantedWords.length && hasWord(lower, wantedWords) && !hasWord(lower, LEADERSHIP_TITLES)) return true;
  const exclude = process.env.RADAR_TITLE_EXCLUDE?.trim()
    ? splitEnvList(process.env.RADAR_TITLE_EXCLUDE.toLowerCase())
    : DEFAULT_TITLE_EXCLUDE;
  const keywords = titleKeywords();
  if (!hasWord(lower, keywords) || hasWord(lower, exclude)) return false;
  // Keywords of your own say which field you look in: the other fields are left out for the default list only.
  return keywords !== DEFAULT_TITLE_KEYWORDS || !OTHER_FIELD.test(lower) || SOFTWARE_WORD.test(lower);
}

/** A location as it is stored and shown: a board's empty region ("Bangalore, , India") leaves no gap behind. */
export const tidyLocation = (location: string) =>
  location
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');

/** Fill the derived fields every adapter would otherwise compute by hand. */
export function finalizeJob(
  job: Omit<ScrapedJob, 'skills' | 'experience_required' | 'work_type'> &
    Partial<Pick<ScrapedJob, 'skills' | 'experience_required' | 'work_type'>>,
): ScrapedJob {
  const description = job.description.slice(0, 12000);
  return {
    ...job,
    title: job.title.trim(),
    description,
    location: job.location?.trim() || 'Not specified',
    work_type: job.work_type ?? inferWorkType(job.location + ' ' + job.title),
    experience_required: job.experience_required ?? inferExperience(job.title, description),
    skills: job.skills?.length ? job.skills : extractSkills(job.title + '\n' + description),
  };
}
